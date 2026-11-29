import { Rpc } from "@opencode/plugin/rpc"

export const KimiUsage = Rpc.define({
  id: "kimi-usage",
  methods: {
    get: {
      input: {
        type: "object",
        properties: {
          force: { type: "boolean" },
          providerID: { enum: ["kimi-code-plan-cn", "kimi-code-plan-global"] },
        },
        required: ["force"],
        additionalProperties: false,
      },
      output: {
        type: "object",
        properties: {
          status: { type: "string" },
          data: {
            anyOf: [
              { type: "null" },
              {
                type: "object",
                properties: {
                  fiveHour: { $ref: "#/$defs/quota" },
                  monthTotal: { anyOf: [{ $ref: "#/$defs/quota" }, { type: "null" }] },
                  monthCode: { anyOf: [{ $ref: "#/$defs/quota" }, { type: "null" }] },
                },
                required: ["fiveHour", "monthTotal", "monthCode"],
                additionalProperties: false,
              },
            ],
          },
          updatedAt: { anyOf: [{ type: "number" }, { type: "null" }] },
        },
        required: ["status", "data", "updatedAt"],
        additionalProperties: false,
        $defs: {
          quota: {
            type: "object",
            properties: {
              usedRatio: { type: "number" },
              resetTime: { anyOf: [{ type: "string" }, { type: "null" }] },
            },
            required: ["usedRatio", "resetTime"],
            additionalProperties: false,
          },
        },
      },
      errors: {},
    },
  },
  events: {},
})
