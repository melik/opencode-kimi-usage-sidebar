import { Plugin } from "@opencode/plugin"
import { KimiUsage } from "./rpc"
import { createUsageService } from "./usage.js"

export default Plugin.define({
  id: "kimi-usage",
  async setup(ctx) {
    const service = createUsageService()
    const registration = await ctx.rpc.register(KimiUsage, {
      get: async (input) => {
        const { force, providerID } = input as { force: boolean; providerID?: string }
        return service.update(force, providerID)
      },
    })
    return () => registration.dispose()
  },
})
