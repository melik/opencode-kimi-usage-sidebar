import { describe, expect, test } from "bun:test"
import { createI18n, resolveLanguage, systemLocale, type Snapshot } from "./i18n"
import { quotaBar } from "./display.js"
import { createDateFormatter, localeHour12, macHour12, systemTimeLocale } from "./time-format"

const afternoon = new Date(2026, 0, 2, 15, 4, 5)
const snapshot: Snapshot = {
  status: "ok",
  data: {
    fiveHour: { usedRatio: 0.85, resetTime: afternoon.toISOString() },
    monthTotal: { usedRatio: 0.52, resetTime: null },
    monthCode: { usedRatio: 0.5, resetTime: null },
  },
  updatedAt: afternoon.getTime(),
}

describe("Kimi usage language", () => {
  test("selects Russian only for Russian locales and falls back to English", () => {
    for (const locale of ["ru", "ru-RU", "ru-KZ", "RU-ru", "ru_RU.UTF-8"]) expect(resolveLanguage(locale)).toBe("ru")
    for (const locale of ["en", "en-US", "en-GB", "de-DE", "zh-CN", "", "russian"]) {
      expect(resolveLanguage(locale)).toBe("en")
    }
    expect(createI18n().language).toBe(resolveLanguage(systemLocale()))
  })

  test("uses POSIX locale precedence and falls back to Intl", () => {
    expect(systemLocale({ LC_ALL: "de_DE.UTF-8", LC_MESSAGES: "ru_RU.UTF-8", LANG: "en_US.UTF-8" })).toBe("de_DE.UTF-8")
    expect(systemLocale({ LC_MESSAGES: "ru_RU.UTF-8", LANG: "en_US.UTF-8" })).toBe("ru_RU.UTF-8")
    expect(systemLocale({ LANG: "ru_RU.UTF-8" })).toBe("ru_RU.UTF-8")
    expect(systemLocale({})).toBe(Intl.DateTimeFormat().resolvedOptions().locale)
  })

  test("translates quota details and retains local 24-hour time", () => {
    const ru = createI18n("ru-RU", false)
    const en = createI18n("en-US", false)
    expect(ru.title).toBe("Подписка Kimi")
    expect(ru.command).toBe("Kimi: обновить квоту")
    expect(ru.details(snapshot)).toContain("5 часов: осталось 15%\n■■■■■■■■□□")
    expect(ru.details(snapshot)).toContain("Месяц: осталось 48%")
    expect(ru.details(snapshot)).not.toContain("Месяц, общий")
    expect(ru.details(snapshot)).not.toContain("Месяц, код")
    expect(ru.details(snapshot)).not.toContain("код")
    expect(en.title).toBe("Kimi subscription")
    expect(en.command).toBe("Kimi: refresh usage")
    expect(en.details(snapshot)).toContain("5 hours: 15% remaining\n■■■■■■■■□□")
    expect(en.details(snapshot)).toContain("Monthly: 48% remaining")
    expect(en.details(snapshot)).not.toContain("Monthly, total")
    expect(en.details(snapshot)).not.toContain("Monthly, coding")
    expect(en.details(snapshot)).not.toContain("coding")
    for (const i18n of [ru, en, createI18n("de-DE", false)]) {
      expect(i18n.details(snapshot)).toContain("15:04")
      expect(i18n.details(snapshot)).not.toContain("15:04:05")
    }
    expect(createI18n("de-DE", false).details(snapshot)).toBe(en.details(snapshot))
  })

  test("formats time independently of the display language", () => {
    const en12 = createI18n("en-US", true).details(snapshot)
    const ru12 = createI18n("ru-RU", true).details(snapshot)
    expect(en12).toContain("3:04")
    expect(en12).toMatch(/PM/i)
    expect(ru12).toContain("3:04")
    expect(createI18n("en-US", false).details(snapshot)).toContain("15:04")
    expect(createI18n("ru-RU", false).details(snapshot)).toContain("15:04")
    const midnight = { ...snapshot, updatedAt: new Date(2026, 0, 2, 0, 4, 5).getTime() }
    expect(createI18n("en-US", false).details(midnight)).toContain("00:04")
    expect(createI18n("en-US", true).details(midnight)).toContain("12:04")
    expect(createI18n("ru-RU", true).details(midnight)).toContain("12:04")
  })

  test("shows the countdown above the window only over 50% usage and for fresh future data", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const reset = new Date(now + (85 * 60_000)).toISOString()
    const value = (ratio: number, resetTime: string | null, status = "ok"): Snapshot => ({
      ...snapshot,
      status,
      data: { ...snapshot.data!, fiveHour: { usedRatio: ratio, resetTime } },
    })
    const ru = createI18n("ru-RU", false)
    const en = createI18n("en-US", false)
    const result = ru.details(value(0.85, reset), now)
    expect(result).toContain("До обновления: 1 ч 25 мин")
    expect(result.indexOf("До обновления:")).toBeLessThan(result.indexOf("Время окна:"))
    expect(en.details(value(0.85, reset), now)).toContain("Time until refresh: 1h 25m")
    expect(en.details(value(0.85, reset), now + 60_000)).toContain("Time until refresh: 1h 24m")
    expect(en.details(value(0.85, reset), now + 85 * 60_000)).not.toContain("Time until refresh:")
    expect(en.details(value(0.5001, reset), now)).toContain("Time until refresh:")
    for (const item of [value(0.5, reset), value(0.49, reset), value(0.9, null), value(0.9, "invalid"), value(0.9, reset, "unavailable"), value(0.9, new Date(now).toISOString())]) {
      expect(en.details(item, now)).not.toContain("Time until refresh:")
    }
    expect(en.details(value(0.9, new Date(now + 1).toISOString()), now)).toContain("Time until refresh: 1m")
  })

  test("shows monthly reset instead of updated time when monthly total is exhausted", () => {
    const exhausted: Snapshot = {
      ...snapshot,
      data: {
        ...snapshot.data!,
        monthTotal: { usedRatio: 1, resetTime: new Date(2026, 11, 3, 0, 0, 0).toISOString() },
      },
    }
    const ru = createI18n("ru-RU", false)
    const en = createI18n("en-US", false)
    expect(ru.details(exhausted)).toContain("Месяц: осталось 0%")
    expect(ru.details(exhausted)).not.toContain("Месяц, общий")
    expect(ru.details(exhausted)).toContain("Сброс месячного лимита:")
    expect(ru.details(exhausted)).not.toContain("Обновлено:")
    expect(en.details(exhausted)).toContain("Monthly: 0% remaining")
    expect(en.details(exhausted)).not.toContain("Monthly, total")
    expect(en.details(exhausted)).toContain("Monthly reset:")
    expect(en.details(exhausted)).not.toContain("Updated:")
  })

  test("omits today's date for both timestamps and uses the system date format otherwise", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const tomorrow = new Date(2026, 0, 3, 15, 4, 5)
    const i18n = createI18n("en-US", false, (date) => `SYSTEM:${date.getDate()}`)
    const today = i18n.details(snapshot, now)
    expect(today).toContain("Window time: 15:04")
    expect(today).toContain("Updated: 15:04")
    expect(today).not.toContain("SYSTEM:")
    const otherDay = i18n.details({ ...snapshot, data: { ...snapshot.data!, fiveHour: { ...snapshot.data!.fiveHour, resetTime: tomorrow.toISOString() } }, updatedAt: tomorrow.getTime() }, now)
    expect(otherDay).toContain("Window time: SYSTEM:3, 15:04")
    expect(otherDay).toContain("Updated: SYSTEM:3, 15:04")
  })

  test("detects macOS time formats and locale defaults", () => {
    expect(macHour12("HH:mm")).toBe(false)
    expect(macHour12("h:mm a")).toBe(true)
    expect(macHour12("unknown")).toBeUndefined()
    expect(localeHour12("en_US.UTF-8")).toBe(true)
    expect(localeHour12("en_GB.UTF-8")).toBe(false)
    expect(localeHour12("ru_RU.UTF-8")).toBe(false)
    expect(typeof localeHour12("invalid locale")).toBe("boolean")
  })

  test("defaults to the locale hour cycle without child processes", () => {
    const result = createI18n("en-US").details(snapshot)
    if (localeHour12(systemTimeLocale())) expect(result).toMatch(/3:04\s?PM/i)
    else expect(result).toContain("15:04")
  })

  test("formats non-today dates with the Intl fallback by default", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const tomorrow = new Date(2026, 0, 3, 15, 4, 5)
    const expected = createDateFormatter(systemTimeLocale())(tomorrow)
    const result = createI18n("en-US", false).details({
      ...snapshot,
      data: { ...snapshot.data!, fiveHour: { ...snapshot.data!.fiveHour, resetTime: tomorrow.toISOString() } },
      updatedAt: tomorrow.getTime(),
    }, now)
    expect(result).toContain(`Window time: ${expected}, 15:04`)
    expect(result).toContain(`Updated: ${expected}, 15:04`)
  })

  test("compact details keeps only the five-hour quota and window time", () => {
    const ru = createI18n("ru-RU", false)
    const en = createI18n("en-US", false)
    const ruCompact = ru.compactDetails(snapshot)
    expect(ruCompact).toContain("5 часов: осталось 15%")
    expect(ruCompact).toContain("Время окна:")
    expect(ruCompact).not.toContain("■")
    expect(ruCompact).not.toContain("□")
    expect(ruCompact).not.toContain("Месяц")
    expect(ruCompact).not.toContain("До обновления")
    expect(ru.compactDetails({ status: "loading", data: null, updatedAt: null })).toBe("Загрузка квоты…")
    const enCompact = en.compactDetails(snapshot)
    expect(enCompact).toContain("5 hours: 15% remaining")
    expect(enCompact).toContain("Window time:")
    expect(enCompact).not.toContain("■")
    expect(enCompact).not.toContain("□")
    expect(enCompact).not.toContain("Monthly")
    expect(enCompact).not.toContain("Time until refresh")
    expect(en.compactDetails({ status: "loading", data: null, updatedAt: null })).toBe("Loading usage…")
  })

  test("translates loading, error, and stale states", () => {
    for (const [locale, loading, missing, unauthorized, unavailable, stale] of [
      ["ru-RU", "Загрузка квоты…", "KIMI_API_KEY недоступен серверу", "Нет доступа к квоте", "Квота недоступна", "данные устарели"],
      ["en-US", "Loading usage…", "KIMI_API_KEY is unavailable to the server", "Unable to access usage", "Usage unavailable", "data is stale"],
    ]) {
      const i18n = createI18n(locale)
      for (const [status, expected] of [["loading", loading], ["missing_key", missing], ["unauthorized", unauthorized], ["unavailable", unavailable]]) {
        expect(i18n.details({ status, data: null, updatedAt: null })).toBe(expected)
      }
      expect(i18n.details({ ...snapshot, status: "unavailable" })).toContain(`${unavailable} — ${stale}`)
    }
  })

  test("clamps quotaBar inputs outside [0, 100]", () => {
    expect(quotaBar(-10)).toBe("■■■■■■■■■■")
    expect(quotaBar(110)).toBe("□□□□□□□□□□")
  })
})
