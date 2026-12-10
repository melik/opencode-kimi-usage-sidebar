import { expect, test, vi } from "vitest"
import { REFRESH_INTERVAL_MS, createInitialRefreshPolicy, isRpcUnavailable, retryOnRpcUnavailable, startDisplayClock } from "./refresh"
import { createUsageService } from "./usage.js"

test("initial refresh checks stay forced until the matching provider is marked done", () => {
  const policy = createInitialRefreshPolicy()
  expect(policy.shouldForce("kimi-code-plan-cn")).toBe(true)
  expect(policy.shouldForce("kimi-code-plan-cn")).toBe(true)

  // Failed and cancelled conceptual flows never call markDone.
  expect(policy.shouldForce("kimi-code-plan-cn")).toBe(true)
  expect(policy.shouldForce("kimi-code-plan-cn")).toBe(true)

  policy.markDone("kimi-code-plan-cn")
  expect(policy.shouldForce("kimi-code-plan-cn")).toBe(false)
  expect(policy.shouldForce("kimi-code-plan-global")).toBe(true)
  expect(policy.shouldForce("kimi-code-plan-global")).toBe(true)

  policy.markDone("kimi-code-plan-global")
  expect(policy.shouldForce("kimi-code-plan-global")).toBe(false)
})

test("a new TUI refreshes cached data once per provider", async () => {
  let usedRatio = 0.2
  let calls = 0
  const service = createUsageService({
    getKey: () => "fake-key",
    now: () => 1000,
    fetcher: (async () => {
      calls++
      return Response.json({ usages: { limit_5h: { used_ratio: usedRatio } } })
    }) as unknown as typeof fetch,
  })
  const firstTui = createInitialRefreshPolicy()
  expect((await service.update(firstTui.shouldForce("kimi-code-plan-cn"), "kimi-code-plan-cn")).data.fiveHour.usedRatio).toBe(0.2)
  firstTui.markDone("kimi-code-plan-cn")
  usedRatio = 0.8
  expect((await service.update(firstTui.shouldForce("kimi-code-plan-cn"), "kimi-code-plan-cn")).data.fiveHour.usedRatio).toBe(0.2)
  const secondTui = createInitialRefreshPolicy()
  expect((await service.update(secondTui.shouldForce("kimi-code-plan-cn"), "kimi-code-plan-cn")).data.fiveHour.usedRatio).toBe(0.8)
  secondTui.markDone("kimi-code-plan-cn")
  expect(calls).toBe(2)
  expect(secondTui.shouldForce("kimi-code-plan-cn")).toBe(false)
  expect(secondTui.shouldForce("kimi-code-plan-global")).toBe(true)
  expect(secondTui.shouldForce("kimi-code-plan-global")).toBe(true)
  secondTui.markDone("kimi-code-plan-global")
  expect(secondTui.shouldForce("kimi-code-plan-global")).toBe(false)
})

test("a failed initial refresh returns stale data with an error status", async () => {
  let status = 200
  const service = createUsageService({
    getKey: () => "fake-key",
    now: () => 1000,
    fetcher: (async () => new Response(JSON.stringify({ usages: { limit_5h: { used_ratio: 0.2 } } }), { status })) as unknown as typeof fetch,
  })
  const first = await service.update(true)
  status = 403
  const initialRefresh = createInitialRefreshPolicy()
  const result = await service.update(initialRefresh.shouldForce("kimi-code-plan-cn"))
  expect(result.status).toBe("unauthorized")
  expect(result.data).toEqual(first.data)
  expect(result.updatedAt).toBe(first.updatedAt)
})

test("the display clock ticks every minute and stops on cleanup", () => {
  vi.useFakeTimers()
  try {
    let ticks = 0
    const stop = startDisplayClock(() => ticks++)
    expect(ticks).toBe(1)
    vi.advanceTimersByTime(59_999)
    expect(ticks).toBe(1)
    vi.advanceTimersByTime(1)
    expect(ticks).toBe(2)
    stop()
    vi.advanceTimersByTime(REFRESH_INTERVAL_MS)
    expect(ticks).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

test("recognizes only rpc.unavailable errors", () => {
  expect(isRpcUnavailable({ type: "rpc.unavailable", message: "RPC is unavailable: kimi-usage" })).toBe(true)
  expect(isRpcUnavailable({ type: "rpc.internal", message: "boom" })).toBe(false)
  expect(isRpcUnavailable(new Error("rpc.unavailable"))).toBe(false)
  expect(isRpcUnavailable(null)).toBe(false)
})

test("retries transient rpc.unavailable errors until ready and stops on non-transient or cancellation", async () => {
  let attempts = 0
  const slept: number[] = []
  const result = await retryOnRpcUnavailable(
    async () => {
      attempts++
      if (attempts < 3) throw { type: "rpc.unavailable", message: "RPC is unavailable: kimi-usage" }
      return "ok"
    },
    {
      delays: [10, 20, 40],
      sleep: async (ms) => { slept.push(ms) },
    },
  )
  expect(result).toBe("ok")
  expect(attempts).toBe(3)
  expect(slept).toEqual([10, 20])

  let nonTransientAttempts = 0
  await expect(
    retryOnRpcUnavailable(
      async () => {
        nonTransientAttempts++
        throw new Error("boom")
      },
      {
        delays: [10, 20],
        sleep: async () => {},
      },
    ),
  ).rejects.toThrow("boom")
  expect(nonTransientAttempts).toBe(1)

  let cancelledAttempts = 0
  let cancelled = false
  const unavailable = { type: "rpc.unavailable", message: "RPC is unavailable: kimi-usage" }
  await expect(
    retryOnRpcUnavailable(
      async () => {
        cancelledAttempts++
        throw unavailable
      },
      {
        delays: [10, 20],
        isCancelled: () => cancelled,
        sleep: async () => { cancelled = true },
      },
    ),
  ).rejects.toEqual(unavailable)
  expect(cancelledAttempts).toBe(1)
})

test("aborting the signal during a retry sleep rejects with an abort error and stops retrying", async () => {
  vi.useFakeTimers()
  try {
    const controller = new AbortController()
    let attempts = 0
    const result = retryOnRpcUnavailable(
      () => {
        attempts++
        throw { type: "rpc.unavailable", message: "RPC is unavailable: kimi-usage" }
      },
      { signal: controller.signal, delays: [10, 20, 40] },
    )
    // The first attempt throws synchronously, so we are now inside the first sleep.
    expect(attempts).toBe(1)
    controller.abort()
    await expect(result).rejects.toMatchObject({ name: "AbortError" })
    expect(attempts).toBe(1)
  } finally {
    vi.useRealTimers()
  }
})

test("does not retry once the signal is already aborted", async () => {
  vi.useFakeTimers()
  try {
    const controller = new AbortController()
    controller.abort()
    let attempts = 0
    await expect(
      retryOnRpcUnavailable(
        async () => {
          attempts++
          throw { type: "rpc.unavailable", message: "RPC is unavailable: kimi-usage" }
        },
        { signal: controller.signal, delays: [10, 20, 40] },
      ),
    ).rejects.toMatchObject({ name: "AbortError" })
    expect(attempts).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
