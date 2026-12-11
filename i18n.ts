import { quotaBar } from "./display.js"
import { REFRESH_INTERVAL_MS } from "./refresh"
import { createDateTimeFormatter } from "./time-format"

const UPDATED_THRESHOLD_MS = 3 * REFRESH_INTERVAL_MS

const formatDuration = (hours: number, minutes: number, hoursUnit: string, minutesUnit: string) =>
  `${hours ? `${hours}${hoursUnit}` : ""}${hours && minutes ? " " : ""}${minutes || !hours ? `${minutes}${minutesUnit}` : ""}`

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
    fiveHoursCountdown: (value: number, countdown: string) => `5 часов: ${quotaBar(value)} ${countdown}`,
    countdown: (minutes: number | null) => minutes === null ? "N/A" : formatDuration(Math.floor(minutes / 60), minutes % 60, " ч", " мин"),
    monthTotal: (value: number) => `Месяц: осталось ${value}%`,
    monthTotalBar: (value: number) => `Месяц:   ${quotaBar(value)} (${value}%)`,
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
    fiveHoursCountdown: (value: number, countdown: string) => `5 hours: ${quotaBar(value)} ${countdown}`,
    countdown: (minutes: number | null) => minutes === null ? "N/A" : formatDuration(Math.floor(minutes / 60), minutes % 60, "h", "m"),
    monthTotal: (value: number) => `Monthly: ${value}% remaining`,
    monthTotalBar: (value: number) => `Monthly: ${quotaBar(value)} (${value}%)`,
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

export function createI18n(locale = systemLocale(), formatLocale?: string) {
  const language = resolveLanguage(locale)
  const text = translations[language]
  const time = createDateTimeFormatter(formatLocale)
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
        text.monthTotalBar(remaining(monthTotal!)),
        Number.isFinite(reset) ? text.monthReset(time(reset, now)) : null,
        snapshot.status !== "ok" ? text.stale(label(snapshot)) : null,
      ].filter(Boolean).join("\n")
    }
    const reset = fiveHour.resetTime ? Date.parse(fiveHour.resetTime) : NaN
    const countdownMinutes = Number.isFinite(reset) ? Math.max(0, Math.ceil((reset - now) / 60_000)) : null
    const countdown = text.countdown(countdownMinutes)
    const value = remaining(fiveHour)
    return [
      text.fiveHoursCountdown(value, countdown),
      monthTotal ? text.monthTotalBar(remaining(monthTotal)) : null,
      snapshot.updatedAt !== null && now - snapshot.updatedAt >= UPDATED_THRESHOLD_MS ? text.updated(time(snapshot.updatedAt, now)) : null,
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
    const countdownMinutes = Number.isFinite(reset) ? Math.max(0, Math.ceil((reset - now) / 60_000)) : null
    const countdown = text.countdown(countdownMinutes)
    return [
      text.fiveHoursCountdown(remaining(fiveHour), countdown),
      snapshot.status !== "ok" ? text.stale(label(snapshot)) : null,
    ].filter(Boolean).join("\n")
  }
  return { language, title: text.title, command: text.command, details, compactDetails }
}
