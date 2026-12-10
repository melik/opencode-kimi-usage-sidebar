import { describe, expect, test } from "vitest"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { configFilePath, readConfigFile, resolveConfig, shouldHide, type KimiUsageConfig } from "./config"

describe("kimi-usage config", () => {
  test("resolves showWhenInactive from the config file and defaults", () => {
    expect(resolveConfig(undefined)).toEqual({ showWhenInactive: false })
    expect(resolveConfig(null)).toEqual({ showWhenInactive: false })
    expect(resolveConfig({ showWhenInactive: true })).toEqual({ showWhenInactive: true })
    expect(resolveConfig({ showWhenInactive: false })).toEqual({ showWhenInactive: false })
  })

  test("ignores non-boolean values", () => {
    expect(resolveConfig({ showWhenInactive: "yes" })).toEqual({ showWhenInactive: false })
    expect(resolveConfig({ showWhenInactive: 1 })).toEqual({ showWhenInactive: false })
    expect(resolveConfig("junk")).toEqual({ showWhenInactive: false })
  })

  test("defaults locale to undefined when missing or not a string", () => {
    expect(resolveConfig({ showWhenInactive: true }).locale).toBeUndefined()
    expect(resolveConfig({ locale: 7 }).locale).toBeUndefined()
    expect(resolveConfig({ locale: null }).locale).toBeUndefined()
    expect(resolveConfig({ locale: true }).locale).toBeUndefined()
    expect(resolveConfig("junk").locale).toBeUndefined()
    expect(resolveConfig(undefined).locale).toBeUndefined()
  })

  test("resolves valid locales and trims whitespace", () => {
    expect(resolveConfig({ locale: "en-US" }).locale).toBe("en-US")
    expect(resolveConfig({ locale: "ru-RU" }).locale).toBe("ru-RU")
    expect(resolveConfig({ locale: " en-US " }).locale).toBe("en-US")
    expect(resolveConfig({ locale: "  fr-FR" }).locale).toBe("fr-FR")
  })

  test("drops empty and whitespace-only locales", () => {
    expect(resolveConfig({ locale: "" }).locale).toBeUndefined()
    expect(resolveConfig({ locale: "   " }).locale).toBeUndefined()
    expect(resolveConfig({ locale: "\t\n" }).locale).toBeUndefined()
  })

  test("ignores unknown config fields", () => {
    expect(resolveConfig({ locale: "en-US", hour12: true, timezone: "UTC" })).toEqual({ showWhenInactive: false, locale: "en-US" })
  })

  test("shouldHide hides inactive providers only when showWhenInactive is disabled", () => {
    const on: KimiUsageConfig = { showWhenInactive: true }
    const off: KimiUsageConfig = { showWhenInactive: false }
    expect(shouldHide(off, undefined)).toBe(true)
    expect(shouldHide(off, "kimi-code-plan-cn")).toBe(false)
    expect(shouldHide(off, "kimi-code-plan-global")).toBe(false)
    expect(shouldHide(on, undefined)).toBe(false)
    expect(shouldHide(on, "kimi-code-plan-cn")).toBe(false)
    expect(shouldHide(on, "kimi-code-plan-global")).toBe(false)
  })

  test("configFilePath honors XDG_CONFIG_HOME and falls back to ~/.config", () => {
    expect(configFilePath({ HOME: "/home/user" }, "/home/user")).toBe("/home/user/.config/opencode/kimi-usage.json")
    expect(configFilePath({ XDG_CONFIG_HOME: "/xdg", HOME: "/home/user" }, "/home/user")).toBe("/xdg/opencode/kimi-usage.json")
  })

  test("readConfigFile returns parsed JSON or undefined on missing/invalid", async () => {
    const dir = await mkdtemp(join(tmpdir(), "kimi-usage-"))
    try {
      const path = join(dir, "kimi-usage.json")
      await writeFile(path, JSON.stringify({ showWhenInactive: true }))
      expect(await readConfigFile(path)).toEqual({ showWhenInactive: true })
      await writeFile(path, "not json")
      expect(await readConfigFile(path)).toBeUndefined()
      expect(await readConfigFile(join(dir, "missing.json"))).toBeUndefined()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
