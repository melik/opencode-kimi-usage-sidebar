import { Plugin } from "@opencode/plugin/tui"
import { batch, createEffect, createMemo, createSignal, onCleanup, Show } from "solid-js"
import { KimiUsage } from "./rpc"
import { createI18n, systemLocale } from "./i18n"
import { systemHour12 } from "./time-format"
import { startDisplayClock } from "./refresh"
import { configFilePath, readConfigFile, resolveConfig } from "./config"
import { createTuiController, type TuiControllerDeps } from "./tui-controller"

export default Plugin.define({
  id: "kimi-usage-tui",
  async setup(ctx) {
    const config = resolveConfig(await readConfigFile(configFilePath()))
    const hour12 = await systemHour12()
    const i18n = createI18n(systemLocale(), hour12)
    return createTuiController({
      config,
      i18n,
      api: ctx.client.rpc(KimiUsage) as TuiControllerDeps["api"],
      data: ctx.data,
      ui: ctx.ui as unknown as TuiControllerDeps["ui"],
      keymap: ctx.keymap,
      location: ctx.location,
      theme: ctx.theme,
      createSignal,
      createMemo,
      batch,
      createEffect,
      onCleanup,
      Show: Show as TuiControllerDeps["Show"],
      startDisplayClock,
    })
  },
})
