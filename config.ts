import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"

export type KimiUsageConfig = {
  showWhenInactive: boolean
  locale?: string
}

const DEFAULTS: KimiUsageConfig = { showWhenInactive: false }

function normalizeLocale(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function pickBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined
}

function showWhenInactiveFrom(value: unknown): boolean | undefined {
  if (typeof value !== "object" || value === null) return undefined
  return pickBoolean((value as Record<string, unknown>).showWhenInactive)
}

function localeFrom(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined
  return normalizeLocale((value as Record<string, unknown>).locale)
}

export function resolveConfig(file: unknown): KimiUsageConfig {
  return {
    showWhenInactive: showWhenInactiveFrom(file) ?? DEFAULTS.showWhenInactive,
    locale: localeFrom(file),
  }
}

export function shouldHide(config: KimiUsageConfig, selected: string | undefined): boolean {
  return !config.showWhenInactive && selected == null
}

export function configFilePath(
  env: Record<string, string | undefined> = process.env,
  home: string = homedir(),
): string {
  const base = env.XDG_CONFIG_HOME || join(home, ".config")
  return join(base, "opencode", "kimi-usage.json")
}

export async function readConfigFile(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, "utf8"))
  } catch {
    return undefined
  }
}
