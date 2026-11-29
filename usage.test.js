import { describe, expect, mock, test } from "bun:test"
import { createServer } from "node:http"
import { createUsageService, parseUsage } from "./usage.js"
import { quotaBar } from "./display.js"

const payload = {
  usages: {
    limit_5h: { used_ratio: 0.3588, reset_time: "2026-11-08T12:13:46Z" },
    limit_month_total: { used_ratio: "0.5031" },
    limit_month_code: { used_ratio: 0.4849 },
  },
}

describe("Kimi usage", () => {
  test("shows used quota as filled squares and remaining quota as empty squares", () => {
    expect(quotaBar(100)).toBe("□□□□□□□□□□")
    expect(quotaBar(85)).toBe("■□□□□□□□□□")
    expect(quotaBar(15)).toBe("■■■■■■■■□□")
    expect(quotaBar(0)).toBe("■■■■■■■■■■")
  })

  test("parses supported quota fields and rejects missing or invalid five-hour usage", () => {
    expect(parseUsage(payload)).toEqual({
      fiveHour: { usedRatio: 0.3588, resetTime: "2026-11-08T12:13:46Z" },
      monthTotal: { usedRatio: 0.5031, resetTime: null },
      monthCode: { usedRatio: 0.4849, resetTime: null },
    })
    expect(parseUsage({ usages: { limit_5h: { used_ratio: 0 } } }).fiveHour.usedRatio).toBe(0)
    for (const used_ratio of [null, "", "  ", -1, "invalid"]) {
      expect(() => parseUsage({ usages: { limit_5h: { used_ratio } } })).toThrow()
    }
    expect(() => parseUsage({})).toThrow()
  })

  test("calls the dependency over HTTP, caches responses, and keeps stale data on errors", async () => {
    let calls = 0
    let authorization
    let status = 200
    const server = createServer((req, res) => {
      calls++
      authorization = req.headers.authorization
      res.writeHead(status, { "content-type": "application/json" })
      res.end(JSON.stringify(status === 200 ? payload : { error: "private details" }))
    })
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    try {
      const port = server.address().port
      let now = 1000
      const service = createUsageService({
        getKey: () => "fake-key",
        now: () => now,
        fetcher: (url, options) => {
          expect(url).toBe("https://api.kimi.ai/coding/v1/usages")
          expect(options.redirect).toBe("error")
          return fetch(`http://127.0.0.1:${port}/usages`, options)
        },
      })
      const [first, concurrent] = await Promise.all([service.update(), service.update()])
      expect(first).toEqual(concurrent)
      expect(first.status).toBe("ok")
      expect(first.updatedAt).toBe(1000)
      expect(calls).toBe(1)
      expect(authorization).toBe("Bearer fake-key")
      await service.update()
      expect(calls).toBe(1)
      now += 120_000
      status = 403
      const stale = await service.update()
      expect(stale.status).toBe("unauthorized")
      expect(stale.data).toEqual(first.data)
      expect(stale.updatedAt).toBe(1000)
      expect(calls).toBe(2)
      await service.update()
      expect(calls).toBe(2)
      status = 200
      expect((await service.update(true)).status).toBe("ok")
      expect(calls).toBe(3)
      expect(JSON.stringify(stale)).not.toContain("fake-key")
      expect(JSON.stringify(stale)).not.toContain("private details")
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
  })

  test("refreshes upstream on a planned poll even when the initial force request was delayed", async () => {
    let calls = 0
    let now = 250
    const service = createUsageService({
      getKey: () => "fake-key",
      now: () => now,
      fetcher: async () => {
        calls++
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      },
    })
    await service.update(true, "kimi-code-plan-global")
    expect(calls).toBe(1)
    now = 120_000
    await service.update(false, "kimi-code-plan-global")
    expect(calls).toBe(2)
  })

  test("reports missing credentials, network errors, and invalid responses without leaking errors", async () => {
    const missing = createUsageService({ getKey: () => "", fetcher: () => { throw new Error("must not call") } })
    expect((await missing.update()).status).toBe("missing_key")
    const failing = createUsageService({ getKey: () => "fake-key", fetcher: async () => { throw new Error("fake-key") } })
    const failure = await failing.update()
    expect(failure.status).toBe("unavailable")
    expect(JSON.stringify(failure)).not.toContain("fake-key")
    const malformed = createUsageService({ getKey: () => "fake-key", fetcher: async () => new Response("{}") })
    expect((await malformed.update()).status).toBe("unavailable")
    const timeout = createUsageService({ getKey: () => "fake-key", fetcher: async () => { throw new DOMException("timeout", "TimeoutError") } })
    expect((await timeout.update()).status).toBe("unavailable")
    const serverError = createUsageService({ getKey: () => "fake-key", fetcher: async () => new Response("", { status: 500 }) })
    expect((await serverError.update()).status).toBe("unavailable")
  })

  test("cancels the response body when the request is not ok", async () => {
    const cancel = mock(() => Promise.resolve())
    const service = createUsageService({
      getKey: () => "fake-key",
      fetcher: async () => ({ ok: false, status: 500, body: { cancel } }),
    })
    const snapshot = await service.update()
    expect(snapshot.status).toBe("unavailable")
    expect(cancel).toHaveBeenCalled()
  })

  test("swallows a rejected body.cancel() promise without an unhandled rejection", async () => {
    const unhandled = []
    const onUnhandled = (reason) => unhandled.push(reason)
    process.on("unhandledRejection", onUnhandled)
    try {
      const cancel = mock(() => Promise.reject(new Error("stream closed")))
      const service = createUsageService({
        getKey: () => "fake-key",
        fetcher: async () => ({ ok: false, status: 500, body: { cancel } }),
      })
      const snapshot = await service.update()
      expect(snapshot.status).toBe("unavailable")
      expect(cancel).toHaveBeenCalled()
      // flush microtasks plus one macrotask so a would-be unhandled rejection can surface
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(unhandled).toEqual([])
    } finally {
      process.off("unhandledRejection", onUnhandled)
    }
  })

  test("uses separate endpoints and caches for CN and Global", async () => {
    const requests = []
    let globalStatus = 403
    const server = createServer((req, res) => {
      requests.push(req.url)
      const global = req.url === "/global"
      res.writeHead(global ? globalStatus : 200, { "content-type": "application/json" })
      res.end(JSON.stringify(global && globalStatus === 200
        ? { usages: { limit_5h: { used_ratio: 0.8 } } }
        : payload))
    })
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
    try {
      const port = server.address().port
      const service = createUsageService({
        getKey: () => "fake-key",
        fetcher: (url, options) => {
          const paths = {
            "https://api.kimi.com/coding/v1/usages": "/cn",
            "https://api.kimi.ai/coding/v1/usages": "/global",
          }
          expect(paths[url]).toBeDefined()
          return fetch(`http://127.0.0.1:${port}${paths[url]}`, options)
        },
      })
      const cn = await service.update(false, "kimi-code-plan-cn")
      const denied = await service.update(false, "kimi-code-plan-global")
      expect(cn.data.fiveHour.usedRatio).toBe(0.3588)
      expect(denied).toEqual({ status: "unauthorized", data: null, updatedAt: null })
      await service.update(false, "kimi-code-plan-cn")
      await service.update(false, "kimi-code-plan-global")
      expect(requests).toEqual(["/cn", "/global"])
      globalStatus = 200
      expect((await service.update(true, "kimi-code-plan-global")).data.fiveHour.usedRatio).toBe(0.8)
      expect((await service.update(false, "kimi-code-plan-cn")).data.fiveHour.usedRatio).toBe(0.3588)
      await expect(service.update(false, "other")).rejects.toThrow("unsupported provider")
    } finally {
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
    }
  })
})
