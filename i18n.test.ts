import { describe, expect, test } from "vitest"
import { readFileSync } from "node:fs"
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
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const ru = createI18n("ru-RU", "en-GB")
    const en = createI18n("en-US", "en-GB")
    expect(ru.title).toBe("Подписка Kimi")
    expect(ru.command).toBe("Kimi: обновить квоту")
    const ruDetails = ru.details(snapshot, now)
    expect(ruDetails).toBe("5 часов: ■■■■■■■■□□ 3 ч 5 мин\nМесяц:   ■■■■■□□□□□ (48%)")
    expect(ruDetails).not.toContain("осталось 15%")
    expect(ruDetails).not.toContain("осталось 48%")
    expect(ruDetails.split("\n").some((line) => /^[■□]+$/.test(line))).toBe(false)
    expect(ruDetails).not.toContain("Месяц, общий")
    expect(ruDetails).not.toContain("Месяц, код")
    expect(ruDetails).not.toContain("код")
    expect(en.title).toBe("Kimi subscription")
    expect(en.command).toBe("Kimi: refresh usage")
    const enDetails = en.details(snapshot, now)
    expect(enDetails).toBe("5 hours: ■■■■■■■■□□ 3h 5m\nMonthly: ■■■■■□□□□□ (48%)")
    expect(enDetails).not.toContain("15% remaining")
    expect(enDetails).not.toContain("48% remaining")
    expect(enDetails.split("\n").some((line) => /^[■□]+$/.test(line))).toBe(false)
    expect(enDetails).not.toContain("Monthly, total")
    expect(enDetails).not.toContain("Monthly, coding")
    expect(enDetails).not.toContain("coding")
    for (const i18n of [ru, en, createI18n("de-DE", "en-GB")]) {
      expect(i18n.details(snapshot)).toContain(shortTime("en-GB", afternoon))
      expect(i18n.details(snapshot)).not.toContain("15:04:05")
    }
    expect(createI18n("de-DE", "en-GB").details(snapshot, now)).toBe(enDetails)
    for (const output of [ruDetails, enDetails]) {
      const [fiveHourLine, monthlyLine] = output.split("\n")
      expect(fiveHourLine.search(/[■□]/)).toBe(monthlyLine.search(/[■□]/))
    }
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

  describe("five-hour countdown details", () => {
    const now = new Date(2026, 0, 2, 17, 43, 0).getTime()
    const resetDate = new Date(2026, 0, 2, 18, 34, 0)
    const withFiveHour = (usedRatio: number, resetTime: string | null, status = "ok"): Snapshot => ({
      status,
      data: {
        fiveHour: { usedRatio, resetTime },
        monthTotal: null,
        monthCode: null,
      },
      updatedAt: now,
    })

    test("renders exactly one bar and countdown line in full and compact modes", () => {
      const current = withFiveHour(0.52, resetDate.toISOString())
      for (const [i18n, line] of [
        [createI18n("en-US", "en-GB"), "5 hours: ■■■■■□□□□□ 51m"],
        [createI18n("ru-RU", "en-GB"), "5 часов: ■■■■■□□□□□ 51 мин"],
      ] as const) {
        expect(i18n.details(current, now)).toBe(line)
        expect(i18n.compactDetails(current, now)).toBe(line)
        expect(line).not.toContain("%")
      }
    })

    test("formats future reset durations with minute ceiling in full and compact modes", () => {
      const en = createI18n("en-US", "en-GB")
      const ru = createI18n("ru-RU", "en-GB")
      for (const [deltaMs, enDuration, ruDuration] of [
        [65 * 60_000, "1h 5m", "1 ч 5 мин"],
        [120 * 60_000, "2h", "2 ч"],
        [60_000, "1m", "1 мин"],
        [1, "1m", "1 мин"],
        [24 * 60 * 60_000 + 51 * 60_000, "24h 51m", "24 ч 51 мин"],
      ] as const) {
        const current = withFiveHour(0.52, new Date(now + deltaMs).toISOString())
        const enLine = `5 hours: ■■■■■□□□□□ ${enDuration}`
        const ruLine = `5 часов: ■■■■■□□□□□ ${ruDuration}`
        expect(en.details(current, now)).toBe(enLine)
        expect(en.compactDetails(current, now)).toBe(enLine)
        expect(ru.details(current, now)).toBe(ruLine)
        expect(ru.compactDetails(current, now)).toBe(ruLine)
      }
    })

    test("shows the countdown at any usage ratio and appends only stale status when needed", () => {
      const en = createI18n("en-US", "en-GB")
      const ru = createI18n("ru-RU", "en-GB")
      const resetTime = resetDate.toISOString()
      for (const [usedRatio, bar] of [
        [0.5, "■■■■■□□□□□"],
        [0.25, "■■□□□□□□□□"],
        [0, "□□□□□□□□□□"],
        [0.85, "■■■■■■■■□□"],
      ] as const) {
        const status = usedRatio === 0.85 ? "unavailable" : "ok"
        const current = withFiveHour(usedRatio, resetTime, status)
        const enLine = `5 hours: ${bar} 51m`
        const ruLine = `5 часов: ${bar} 51 мин`
        const enExpected = status === "ok" ? enLine : `${enLine}\nUsage unavailable — data is stale`
        const ruExpected = status === "ok" ? ruLine : `${ruLine}\nКвота недоступна — данные устарели`
        expect(en.details(current, now)).toBe(enExpected)
        expect(en.compactDetails(current, now)).toBe(enExpected)
        expect(ru.details(current, now)).toBe(ruExpected)
        expect(ru.compactDetails(current, now)).toBe(ruExpected)
        for (const output of [enExpected, ruExpected]) {
          expect(output).not.toContain("Time until refresh")
          expect(output).not.toContain("Window time")
          expect(output).not.toContain("До обновления")
          expect(output).not.toContain("Время окна")
        }
      }
    })

    test("clamps past and current reset countdowns to zero in full and compact modes", () => {
      const en = createI18n("en-US", "en-GB")
      const ru = createI18n("ru-RU", "en-GB")
      for (const reset of [new Date(now), new Date(now - 1), new Date(now - 5 * 60_000)]) {
        const current = withFiveHour(0.52, reset.toISOString())
        expect(en.details(current, now)).toBe("5 hours: ■■■■■□□□□□ 0m")
        expect(en.compactDetails(current, now)).toBe("5 hours: ■■■■■□□□□□ 0m")
        expect(ru.details(current, now)).toBe("5 часов: ■■■■■□□□□□ 0 мин")
        expect(ru.compactDetails(current, now)).toBe("5 часов: ■■■■■□□□□□ 0 мин")
      }
    })

    test("renders N/A for missing or invalid reset in full and compact modes", () => {
      const en = createI18n("en-US", "en-GB")
      const ru = createI18n("ru-RU", "en-GB")
      for (const resetTime of [null, "", "invalid", "2026-13-45T99:99:99Z"]) {
        const current = withFiveHour(0.52, resetTime)
        expect(en.details(current, now)).toBe("5 hours: ■■■■■□□□□□ N/A")
        expect(en.compactDetails(current, now)).toBe("5 hours: ■■■■■□□□□□ N/A")
        expect(ru.details(current, now)).toBe("5 часов: ■■■■■□□□□□ N/A")
        expect(ru.compactDetails(current, now)).toBe("5 часов: ■■■■■□□□□□ N/A")
      }
    })

    test("does not add five-hour details when the monthly total is exhausted", () => {
      const exhausted = withFiveHour(0.52, resetDate.toISOString())
      exhausted.data!.monthTotal = { usedRatio: 1, resetTime: null }
      expect(createI18n("en-US", "en-GB").details(exhausted, now)).toBe("Monthly: ■■■■■■■■■■ (0%)")
      expect(createI18n("ru-RU", "en-GB").details(exhausted, now)).toBe("Месяц:   ■■■■■■■■■■ (0%)")
    })

    test("removes translations made unused by the final format", () => {
      const source = readFileSync(new URL("./i18n.ts", import.meta.url), "utf8")
      expect(source).not.toMatch(/^\s+fiveHours:/m)
      for (const name of ["fiveHoursBar", "fiveHoursResetTime", "fiveHoursBarCountdown", "untilRefresh", "windowTime"]) {
        expect(source).not.toContain(name)
      }
    })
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
    const ruDetails = ru.details(exhausted)
    expect(ruDetails).toContain("Месяц:   ■■■■■■■■■■ (0%)")
    expect(ruDetails).not.toContain("осталось 0%")
    expect(ruDetails).not.toContain("Месяц, общий")
    expect(ruDetails).toContain("Сброс месячного лимита:")
    expect(ruDetails).not.toContain("Обновлено:")
    const enDetails = en.details(exhausted)
    expect(enDetails).toContain("Monthly: ■■■■■■■■■■ (0%)")
    expect(enDetails).not.toContain("0% remaining")
    expect(enDetails).not.toContain("Monthly, total")
    expect(enDetails).toContain("Monthly reset:")
    expect(enDetails).not.toContain("Updated:")
  })

  test("omits today's date and formats another day as short date plus short time", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const tomorrow = new Date(2026, 0, 3, 15, 4, 5)
    const i18n = createI18n("en-US", "en-GB")
    const atMonthlyReset = (resetTime: string): Snapshot => ({
      ...snapshot,
      data: { ...snapshot.data!, monthTotal: { usedRatio: 1, resetTime } },
    })
    const today = i18n.details(atMonthlyReset(afternoon.toISOString()), now)
    expect(today).toContain(`Monthly reset: ${shortTime("en-GB", afternoon)}`)
    expect(today).not.toContain("Updated:")
    expect(today).not.toContain(shortDateTime("en-GB", afternoon))
    const otherDay = i18n.details(atMonthlyReset(tomorrow.toISOString()), now)
    expect(otherDay).toContain(`Monthly reset: ${shortDateTime("en-GB", tomorrow)}`)
    expect(otherDay).not.toContain("Updated:")
  })

  test("defaults the format locale to the runtime default, not the display language", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const tomorrow = new Date(2026, 0, 3, 15, 4, 5)
    const atMonthlyReset = (resetTime: string): Snapshot => ({
      ...snapshot,
      data: { ...snapshot.data!, monthTotal: { usedRatio: 1, resetTime } },
    })
    const result = createI18n("en-US").details(atMonthlyReset(tomorrow.toISOString()), now)
    expect(result).toContain(`Monthly reset: ${shortDateTime(undefined, tomorrow)}`)
    expect(result).not.toContain("Updated:")
    expect(createI18n("en-US").details(atMonthlyReset(afternoon.toISOString()), now)).toContain(`Monthly reset: ${shortTime(undefined, afternoon)}`)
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

  test("compact details keeps only the five-hour bar and countdown plus stale status", () => {
    const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
    const ru = createI18n("ru-RU", "en-GB")
    const en = createI18n("en-US", "en-GB")
    const ruLine = "5 часов: ■■■■■■■■□□ 3 ч 5 мин"
    const ruCompact = ru.compactDetails(snapshot, now)
    expect(ruCompact).toBe(ruLine)
    expect(ruCompact).not.toContain("%")
    expect(ruCompact).not.toContain("Время окна")
    expect(ruCompact).not.toContain("Месяц")
    expect(ruCompact).not.toContain("До обновления")
    expect(ru.compactDetails({ status: "loading", data: null, updatedAt: null })).toBe("Загрузка квоты…")
    expect(ru.compactDetails({ ...snapshot, status: "unavailable" }, now)).toBe(`${ruLine}\nКвота недоступна — данные устарели`)
    const enLine = "5 hours: ■■■■■■■■□□ 3h 5m"
    const enCompact = en.compactDetails(snapshot, now)
    expect(enCompact).toBe(enLine)
    expect(enCompact).not.toContain("%")
    expect(enCompact).not.toContain("Window time")
    expect(enCompact).not.toContain("Monthly")
    expect(enCompact).not.toContain("Time until refresh")
    expect(en.compactDetails({ status: "loading", data: null, updatedAt: null })).toBe("Loading usage…")
    expect(en.compactDetails({ ...snapshot, status: "unavailable" }, now)).toBe(`${enLine}\nUsage unavailable — data is stale`)
    const exhausted: Snapshot = {
      ...snapshot,
      data: { ...snapshot.data!, monthTotal: { usedRatio: 1, resetTime: null } },
    }
    const ruExhaustedCompact = ru.compactDetails(exhausted)
    expect(ruExhaustedCompact).toContain("Месяц: осталось 0%")
    expect(ruExhaustedCompact).not.toContain("■")
    expect(ruExhaustedCompact).not.toContain("□")
    const enExhaustedCompact = en.compactDetails(exhausted)
    expect(enExhaustedCompact).toContain("Monthly: 0% remaining")
    expect(enExhaustedCompact).not.toContain("■")
    expect(enExhaustedCompact).not.toContain("□")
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
