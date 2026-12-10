import { expect, test } from "vitest"
import { readFileSync } from "node:fs"
import { createDateTimeFormatter, createTimeFormatter } from "./time-format"

const timeOptions: Intl.DateTimeFormatOptions = { timeStyle: "short" }
const dateTimeOptions: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" }

test("formats the same local day as time-only using the short time style", () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
  const at = (hours: number, minutes: number) => new Date(2026, 0, 2, hours, minutes, 0).getTime()
  const format = createDateTimeFormatter("en-US")
  for (const [hours, minutes] of [[0, 4], [9, 30], [15, 4], [23, 59]]) {
    const date = new Date(at(hours, minutes))
    expect(format(at(hours, minutes), now)).toBe(new Intl.DateTimeFormat("en-US", timeOptions).format(date))
  }
})

test("formats another local day as short date plus short time", () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
  const yesterday = new Date(2026, 0, 1, 23, 30, 0).getTime()
  const tomorrow = new Date(2026, 0, 3, 8, 15, 0).getTime()
  const format = createDateTimeFormatter("en-US")
  expect(format(yesterday, now)).toBe(new Intl.DateTimeFormat("en-US", dateTimeOptions).format(new Date(yesterday)))
  expect(format(tomorrow, now)).toBe(new Intl.DateTimeFormat("en-US", dateTimeOptions).format(new Date(tomorrow)))
})

test("honors an explicit en-US format locale for both branches", () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
  const today = new Date(2026, 0, 2, 15, 4, 0).getTime()
  const other = new Date(2026, 10, 8, 12, 0, 0).getTime()
  const format = createDateTimeFormatter("en-US")
  expect(format(today, now)).toBe(new Intl.DateTimeFormat("en-US", timeOptions).format(new Date(today)))
  expect(format(other, now)).toBe(new Intl.DateTimeFormat("en-US", dateTimeOptions).format(new Date(other)))
})

test("honors an explicit ru-RU format locale for both branches", () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
  const today = new Date(2026, 0, 2, 15, 4, 0).getTime()
  const other = new Date(2026, 10, 8, 12, 0, 0).getTime()
  const format = createDateTimeFormatter("ru-RU")
  expect(format(today, now)).toBe(new Intl.DateTimeFormat("ru-RU", timeOptions).format(new Date(today)))
  expect(format(other, now)).toBe(new Intl.DateTimeFormat("ru-RU", dateTimeOptions).format(new Date(other)))
})

test("falls back to the runtime default locale for an invalid format locale on both branches", () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
  const today = new Date(2026, 0, 2, 15, 4, 0).getTime()
  const other = new Date(2026, 10, 8, 12, 0, 0).getTime()
  const format = createDateTimeFormatter("invalid locale")
  expect(format(today, now)).toBe(new Intl.DateTimeFormat(undefined, timeOptions).format(new Date(today)))
  expect(format(other, now)).toBe(new Intl.DateTimeFormat(undefined, dateTimeOptions).format(new Date(other)))
})

test("defaults now to the current time", () => {
  const format = createDateTimeFormatter("en-US")
  const result = format(Date.now())
  expect(typeof result).toBe("string")
  expect(result.length).toBeGreaterThan(0)
})

test("compares local day boundaries", () => {
  const format = createDateTimeFormatter("en-US")
  const now = new Date(2026, 0, 2, 0, 0, 0).getTime()
  const justBefore = new Date(2026, 0, 1, 23, 59, 0).getTime()
  const justAfter = new Date(2026, 0, 2, 0, 1, 0).getTime()
  expect(format(justBefore, now)).toBe(new Intl.DateTimeFormat("en-US", dateTimeOptions).format(new Date(justBefore)))
  expect(format(justAfter, now)).toBe(new Intl.DateTimeFormat("en-US", timeOptions).format(new Date(justAfter)))
})

test("formats time-only even when the timestamp falls on another local day", () => {
  const now = new Date(2026, 0, 2, 12, 0, 0).getTime()
  const tomorrow = new Date(2026, 0, 3, 18, 34, 0)
  const yesterday = new Date(2026, 0, 1, 8, 5, 0)
  const formatTime = createTimeFormatter("en-GB")
  const formatDateTime = createDateTimeFormatter("en-GB")
  for (const date of [tomorrow, yesterday]) {
    expect(formatTime(date.getTime())).toBe(new Intl.DateTimeFormat("en-GB", timeOptions).format(date))
    expect(formatTime(date.toISOString())).toBe(new Intl.DateTimeFormat("en-GB", timeOptions).format(date))
    expect(formatTime(date.getTime())).not.toBe(formatDateTime(date.getTime(), now))
  }
})

test("falls back to the runtime default locale for an invalid locale in time-only formatting", () => {
  const tomorrow = new Date(2026, 0, 3, 18, 34, 0)
  const formatTime = createTimeFormatter("invalid locale")
  expect(formatTime(tomorrow.getTime())).toBe(new Intl.DateTimeFormat(undefined, timeOptions).format(tomorrow))
})

test("uses Intl only, without native OS override detection", () => {
  const source = readFileSync(new URL("./time-format.ts", import.meta.url), "utf8")
  expect(source).not.toContain("child_process")
  expect(source).not.toContain("execFile")
  expect(source).not.toContain("osascript")
  expect(source).not.toContain("powershell")
  expect(source).not.toContain("process.platform")
  expect(source).not.toContain("datePattern")
})
