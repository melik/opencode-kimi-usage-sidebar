import { describe, expect, test } from "vitest"
import { createI18n, resolveLanguage, systemLocale, type Snapshot } from "./i18n"
import { quotaBar } from "./display.js"
import { REFRESH_INTERVAL_MS } from "./refresh"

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

const shortTime = (locale: string | undefined, date: Date) =>
  new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(date)
const shortDateTime = (locale: string | undefined, date: Date) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "short" }).format(date)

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

  test("translates quota details independently of the format locale", () => {
    const ru = createI18n("ru-RU", "en-GB")
    const en = createI18n("en-US", "en-GB")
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
    for (const i18n of [ru, en, createI18n("de-DE", "en-GB")]) {
      expect(i18n.details(snapshot)).toContain(shortTime("en-GB", afternoon))
      expect(i18n.details(snapshot)).not.toContain("15:04:05")
    }
    expect(createI18n("de-DE", "en-GB").details(snapshot)).toBe(en.details(snapshot))
  })

  test("formats time via the format locale, not the display language", () => {
    const gbRu = createI18n("ru-RU", "en-GB").details(snapshot)
    const gbEn = createI18n("en-US", "en-GB").details(snapshot)
    expect(gbRu).toContain(shortTime("en-GB", afternoon))
    expect(gbEn).toContain(shortTime("en-GB", afternoon))
    const usEn = createI18n("en-US", "en-US").details(snapshot)
    expect(usEn).toContain(shortTime("en-US", afternoon))
    expect(usEn).not.toContain(shortTime("en-GB", afternoon))
    const midnight = { ...snapshot, updatedAt: new Date(2026, 0, 2, 0, 4, 5).getTime() }
    expect(createI18n("en-US", "en-GB").details(midnight)).toContain(shortTime("en-GB", new Date(2026, 0, 2, 0, 4, 5)))
    expect(createI18n("en-US", "en-US").details(midnight)).toContain(shortTime("en-US", new Date(2026, 0, 2, 0, 4, 5)))
  })

  test("shows the countdown above the window only over 50% usage and for fresh future data", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const reset = new Date(now + (85 * 60_000)).toISOString()
    const value = (ratio: number, resetTime: string | null, status = "ok"): Snapshot => ({
      ...snapshot,
      status,
      data: { ...snapshot.data!, fiveHour: { usedRatio: ratio, resetTime } },
    })
    const ru = createI18n("ru-RU", "en-GB")
    const en = createI18n("en-US", "en-GB")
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
    const ru = createI18n("ru-RU", "en-GB")
    const en = createI18n("en-US", "en-GB")
    expect(ru.details(exhausted)).toContain("Месяц: осталось 0%")
    expect(ru.details(exhausted)).not.toContain("Месяц, общий")
    expect(ru.details(exhausted)).toContain("Сброс месячного лимита:")
    expect(ru.details(exhausted)).not.toContain("Обновлено:")
    expect(en.details(exhausted)).toContain("Monthly: 0% remaining")
    expect(en.details(exhausted)).not.toContain("Monthly, total")
    expect(en.details(exhausted)).toContain("Monthly reset:")
    expect(en.details(exhausted)).not.toContain("Updated:")
  })

  test("omits today's date and formats another day as short date plus short time", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const tomorrow = new Date(2026, 0, 3, 15, 4, 5)
    const i18n = createI18n("en-US", "en-GB")
    const today = i18n.details(snapshot, now)
    expect(today).toContain(`Window time: ${shortTime("en-GB", afternoon)}`)
    expect(today).not.toContain("Updated:")
    expect(today).not.toContain(shortDateTime("en-GB", afternoon))
    const otherDay = i18n.details({ ...snapshot, data: { ...snapshot.data!, fiveHour: { ...snapshot.data!.fiveHour, resetTime: tomorrow.toISOString() } }, updatedAt: tomorrow.getTime() }, now)
    expect(otherDay).toContain(`Window time: ${shortDateTime("en-GB", tomorrow)}`)
    expect(otherDay).not.toContain("Updated:")
  })

  test("defaults the format locale to the runtime default, not the display language", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const tomorrow = new Date(2026, 0, 3, 15, 4, 5)
    const expected = shortDateTime(undefined, tomorrow)
    const result = createI18n("en-US").details({
      ...snapshot,
      data: { ...snapshot.data!, fiveHour: { ...snapshot.data!.fiveHour, resetTime: tomorrow.toISOString() } },
      updatedAt: tomorrow.getTime(),
    }, now)
    expect(result).toContain(`Window time: ${expected}`)
    expect(result).not.toContain("Updated:")
    expect(createI18n("en-US").details(snapshot, now)).toContain(`Window time: ${shortTime(undefined, afternoon)}`)
  })

  test("hides Updated until the last success is at least three refresh intervals old", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const ru = createI18n("ru-RU", "en-GB")
    const en = createI18n("en-US", "en-GB")
    const atAge = (ageMs: number): Snapshot => ({ ...snapshot, updatedAt: now - ageMs })

    for (const age of [0, 30_000, 2 * 60_000, 4 * 60_000, 3 * REFRESH_INTERVAL_MS - 1]) {
      const current = atAge(age)
      expect(en.details(current, now)).not.toContain("Updated:")
      expect(ru.details(current, now)).not.toContain("Обновлено:")
    }

    const thresholdSuccess = new Date(now - 3 * REFRESH_INTERVAL_MS)
    expect(en.details(atAge(3 * REFRESH_INTERVAL_MS), now)).toContain(`Updated: ${shortTime("en-GB", thresholdSuccess)}`)
    expect(ru.details(atAge(3 * REFRESH_INTERVAL_MS), now)).toContain(`Обновлено: ${shortTime("en-GB", thresholdSuccess)}`)

    const olderSuccess = new Date(now - (3 * REFRESH_INTERVAL_MS + 5 * 60_000))
    expect(en.details(atAge(3 * REFRESH_INTERVAL_MS + 5 * 60_000), now)).toContain(`Updated: ${shortTime("en-GB", olderSuccess)}`)

    const previousDaySuccess = new Date(2026, 0, 1, 11, 54, 5)
    expect(en.details({ ...snapshot, updatedAt: previousDaySuccess.getTime() }, now)).toContain(`Updated: ${shortDateTime("en-GB", previousDaySuccess)}`)
    expect(ru.details({ ...snapshot, updatedAt: previousDaySuccess.getTime() }, now)).toContain(`Обновлено: ${shortDateTime("en-GB", previousDaySuccess)}`)
  })

  test("a newer successful refresh hides a previously visible Updated timestamp", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const en = createI18n("en-US", "en-GB")
    const staleSuccess = { ...snapshot, updatedAt: now - 10 * 60_000 }
    expect(en.details(staleSuccess, now)).toContain(`Updated: ${shortTime("en-GB", new Date(staleSuccess.updatedAt))}`)

    const refreshed = { ...staleSuccess, status: "ok", updatedAt: now }
    expect(en.details(refreshed, now)).not.toContain("Updated:")
  })

  test("applies the same Updated age rule across statuses while keeping stale warnings unchanged", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const en = createI18n("en-US", "en-GB")
    const ru = createI18n("ru-RU", "en-GB")
    const oldUpdatedAt = now - 3 * REFRESH_INTERVAL_MS

    for (const [status, staleEn, staleRu] of [
      ["ok", null, null],
      ["unavailable", "Usage unavailable — data is stale", "Квота недоступна — данные устарели"],
      ["missing_key", "KIMI_API_KEY is unavailable to the server — data is stale", "KIMI_API_KEY недоступен серверу — данные устарели"],
      ["unauthorized", "Unable to access usage — data is stale", "Нет доступа к квоте — данные устарели"],
    ] as const) {
      for (const updatedAt of [now - 2 * 60_000, oldUpdatedAt, null]) {
        const current = { ...snapshot, status, updatedAt }
        const outputs = [
          [en.details(current, now), staleEn, "Updated:", "data is stale"],
          [ru.details(current, now), staleRu, "Обновлено:", "данные устарели"],
        ] as const
        for (const [output, stale, updatedLabel, staleMarker] of outputs) {
          if (updatedAt === null || updatedAt === now - 2 * 60_000) expect(output).not.toContain(updatedLabel)
          else expect(output).toContain(`${updatedLabel} ${shortTime("en-GB", new Date(updatedAt))}`)
          if (stale === null) expect(output).not.toContain(staleMarker)
          else expect(output).toContain(stale)
        }
      }
    }
  })

  test("compact details keeps only the five-hour quota and window time", () => {
    const ru = createI18n("ru-RU", "en-GB")
    const en = createI18n("en-US", "en-GB")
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
      const i18n = createI18n(locale, "en-GB")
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
