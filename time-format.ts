import { execFile } from "node:child_process"

export function systemTimeLocale(env: Record<string, string | undefined> = process.env) {
  return env.LC_ALL || env.LC_TIME || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale
}

export function createDateFormatter(
  locale = systemTimeLocale(),
  native: ((date: Date) => string | undefined) | null = null,
) {
  const normalized = locale.split(/[.@]/, 1)[0].replaceAll("_", "-")
  let formatter: Intl.DateTimeFormat
  try {
    formatter = new Intl.DateTimeFormat(normalized || undefined, { year: "numeric", month: "numeric", day: "numeric" })
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    formatter = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "numeric", day: "numeric" })
  }
  const cache = new Map<string, string>()
  return (date: Date) => {
    const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`
    if (cache.has(key)) return cache.get(key)!
    let systemDate: string | undefined
    try {
      systemDate = native?.(date)
    } catch {
      systemDate = undefined
    }
    const formatted = systemDate || formatter.format(date)
    cache.set(key, formatted)
    return formatted
  }
}

export function macHour12(format: string): boolean | undefined {
  const hour = format.match(/(?:^|[^a-zA-Z'])([HkhK]{1,2})(?=$|[^a-zA-Z'])/)?.[1]
  if (hour && /^[Hk]+$/.test(hour)) return false
  if (hour && /^[hK]+$/.test(hour)) return true
  return undefined
}

export function localeHour12(locale: string | undefined): boolean {
  const normalized = locale?.split(/[.@]/, 1)[0].replaceAll("_", "-")
  try {
    return new Intl.DateTimeFormat(normalized || undefined, { hour: "numeric" }).resolvedOptions().hour12 ?? false
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hour12 ?? false
  }
}

export async function systemHour12(): Promise<boolean> {
  if (process.platform === "darwin") {
    const value = await new Promise<boolean | undefined>((resolve) => {
      try {
        execFile("/usr/bin/osascript", [
          "-l", "JavaScript", "-e",
          'ObjC.import("Foundation"); ObjC.unwrap($.NSDateFormatter.dateFormatFromTemplateOptionsLocale("jmm", 0, $.NSLocale.currentLocale))',
        ], {
          encoding: "utf8",
          timeout: 1500,
          // @types/node 26 dropped `stdio` from `ExecFileOptions`; keep it for piped stdout.
          stdio: ["ignore", "pipe", "ignore"],
        } as Parameters<typeof execFile>[2] & { encoding: BufferEncoding; stdio: readonly string[] }, (error, stdout) => {
          resolve(error ? undefined : macHour12(stdout))
        })
      } catch {
        resolve(undefined)
      }
    })
    if (value !== undefined) return value
  }
  return localeHour12(systemTimeLocale())
}
