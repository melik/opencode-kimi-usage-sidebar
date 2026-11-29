import { quotaBar } from "./display.js"
import { createDateFormatter, localeHour12, systemTimeLocale } from "./time-format"

type Quota = { usedRatio: number; resetTime: string | null }
export type Snapshot = {
  status: string
  data: { fiveHour: Quota; monthTotal: Quota | null; monthCode: Quota | null } | null
  updatedAt: number | null
}

const translations = {
  ru: {
    title: "Подписка Kimi",
    command: "Kimi: обновить квоту",
    missingKey: "KIMI_API_KEY недоступен серверу",
    unauthorized: "Нет доступа к квоте",
    unavailable: "Квота недоступна",
    loading: "Загрузка квоты…",
    fiveHours: (value: number) => `5 часов: осталось ${value}%`,
    untilRefresh: (hours: number, minutes: number) => `До обновления: ${hours ? `${hours} ч` : ""}${hours && minutes ? " " : ""}${minutes ? `${minutes} мин` : ""}`,
    windowTime: (value: string) => `Время окна: ${value}`,
    monthTotal: (value: number) => `Месяц: осталось ${value}%`,
    monthReset: (value: string) => `Сброс месячного лимита: ${value}`,
    updated: (value: string) => `Обновлено: ${value}`,
    stale: (value: string) => `${value} — данные устарели`,
  },
  en: {
    title: "Kimi subscription",
    command: "Kimi: refresh usage",
    missingKey: "KIMI_API_KEY is unavailable to the server",
    unauthorized: "Unable to access usage",
    unavailable: "Usage unavailable",
    loading: "Loading usage…",
    fiveHours: (value: number) => `5 hours: ${value}% remaining`,
    untilRefresh: (hours: number, minutes: number) => `Time until refresh: ${hours ? `${hours}h` : ""}${hours && minutes ? " " : ""}${minutes ? `${minutes}m` : ""}`,
    windowTime: (value: string) => `Window time: ${value}`,
    monthTotal: (value: number) => `Monthly: ${value}% remaining`,
    monthReset: (value: string) => `Monthly reset: ${value}`,
    updated: (value: string) => `Updated: ${value}`,
    stale: (value: string) => `${value} — data is stale`,
  },
}

export function resolveLanguage(locale: string): "ru" | "en" {
  return /^ru(?:[-_.@]|$)/i.test(locale) ? "ru" : "en"
}

export function systemLocale(env: Record<string, string | undefined> = process.env) {
  return env.LC_ALL || env.LC_MESSAGES || env.LANG || Intl.DateTimeFormat().resolvedOptions().locale
}

export function createI18n(
  locale = systemLocale(),
  hour12: boolean = localeHour12(systemTimeLocale()),
  formatDate = createDateFormatter(),
) {
  const language = resolveLanguage(locale)
  const text = translations[language]
  const formatClock = new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit", hourCycle: hour12 ? "h12" : "h23" })
  const time = (value: string | number, now: number) => {
    const date = new Date(value)
    const today = new Date(now)
    const clock = formatClock.format(date)
    const sameDay = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate()
    return sameDay ? clock : `${formatDate(date)}, ${clock}`
  }
  const remaining = (quota: Quota) => Math.round(Math.max(0, Math.min(1, 1 - quota.usedRatio)) * 100)
  const monthTotalExhausted = (snapshot: Snapshot) =>
    snapshot.data?.monthTotal != null && snapshot.data.monthTotal.usedRatio >= 1
  const label = (snapshot: Snapshot) => {
    if (snapshot.status === "missing_key") return text.missingKey
    if (snapshot.status === "unauthorized") return text.unauthorized
    if (snapshot.status === "unavailable") return text.unavailable
    return text.loading
  }
  const details = (snapshot: Snapshot, now = Date.now()) => {
    if (!snapshot.data) return label(snapshot)
    const { fiveHour, monthTotal } = snapshot.data
    if (monthTotalExhausted(snapshot)) {
      const reset = monthTotal!.resetTime ? Date.parse(monthTotal!.resetTime) : NaN
      return [
        text.monthTotal(remaining(monthTotal!)),
        Number.isFinite(reset) ? text.monthReset(time(reset, now)) : null,
        snapshot.status !== "ok" ? text.stale(label(snapshot)) : null,
      ].filter(Boolean).join("\n")
    }
    const reset = fiveHour.resetTime ? Date.parse(fiveHour.resetTime) : NaN
    const minutes = snapshot.status === "ok" && fiveHour.usedRatio > 0.5 && reset > now
      ? Math.ceil((reset - now) / 60_000) : 0
    return [
      text.fiveHours(remaining(fiveHour)),
      quotaBar(remaining(fiveHour)),
      minutes ? text.untilRefresh(Math.floor(minutes / 60), minutes % 60) : null,
      Number.isFinite(reset) ? text.windowTime(time(reset, now)) : null,
      monthTotal ? text.monthTotal(remaining(monthTotal)) : null,
      snapshot.updatedAt !== null ? text.updated(time(snapshot.updatedAt, now)) : null,
      snapshot.status !== "ok" ? text.stale(label(snapshot)) : null,
    ].filter(Boolean).join("\n")
  }
  const compactDetails = (snapshot: Snapshot, now = Date.now()) => {
    if (!snapshot.data) return label(snapshot)
    const { fiveHour, monthTotal } = snapshot.data
    if (monthTotalExhausted(snapshot)) {
      return [
        text.monthTotal(remaining(monthTotal!)),
        snapshot.status !== "ok" ? text.stale(label(snapshot)) : null,
      ].filter(Boolean).join("\n")
    }
    const reset = fiveHour.resetTime ? Date.parse(fiveHour.resetTime) : NaN
    return [
      text.fiveHours(remaining(fiveHour)),
      Number.isFinite(reset) ? text.windowTime(time(reset, now)) : null,
      snapshot.status !== "ok" ? text.stale(label(snapshot)) : null,
    ].filter(Boolean).join("\n")
  }
  return { language, title: text.title, command: text.command, details, compactDetails }
}
