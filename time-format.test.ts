import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { createDateFormatter, localeHour12, systemHour12, systemTimeLocale } from "./time-format"

test("uses time locale independently of the language and normalizes POSIX locales", () => {
  expect(systemTimeLocale({ LC_ALL: "de_DE.UTF-8", LC_TIME: "en_GB.UTF-8", LANG: "en_US.UTF-8" })).toBe("de_DE.UTF-8")
  expect(systemTimeLocale({ LC_TIME: "en_GB.UTF-8", LANG: "en_US.UTF-8" })).toBe("en_GB.UTF-8")
  const date = new Date(2026, 10, 8, 12)
  expect(createDateFormatter("en_US.UTF-8")(date)).toBe("11/8/2026")
  expect(createDateFormatter("en_GB.UTF-8", null)(date)).toBe("08/11/2026")
})

test("resolves the system hour cycle asynchronously with a locale fallback", async () => {
  const pending = systemHour12()
  expect(pending).toBeInstanceOf(Promise)
  expect(typeof await pending).toBe("boolean")
  expect(typeof await systemHour12()).toBe("boolean")
  expect(localeHour12(systemTimeLocale())).toBeTypeOf("boolean")
})

test("never blocks the date render path with synchronous child processes", () => {
  const source = readFileSync(new URL("./time-format.ts", import.meta.url), "utf8")
  expect(source).not.toContain("spawnSync")
  expect(source).not.toContain("macDate")
  expect(createDateFormatter("en_US.UTF-8")(new Date(2026, 10, 8, 12))).toBe("11/8/2026")
})

test("prefers the native system date and caches it, falling back when unavailable", () => {
  let calls = 0
  const date = new Date(2026, 10, 8, 12)
  const native = createDateFormatter("en_US.UTF-8", () => { calls++; return "08.11.2026" })
  expect(native(date)).toBe("08.11.2026")
  expect(native(date)).toBe("08.11.2026")
  expect(calls).toBe(1)
  expect(createDateFormatter("en_US.UTF-8", () => undefined)(date)).toBe("11/8/2026")
  expect(createDateFormatter("en_US.UTF-8", () => { throw new Error("unavailable") })(date)).toBe("11/8/2026")
  expect(createDateFormatter("invalid locale", null)(date)).toBeTruthy()
})
