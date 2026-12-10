import { afterAll, afterEach, expect, test, vi } from "vitest"
import { type Snapshot } from "./i18n"
import { startDisplayClock } from "./refresh"
import type { Accessor, Setter, TuiControllerDeps } from "./tui-controller"

type Effect = {
  cleanups: Array<() => void>
  disposed: boolean
}

const effects: Effect[] = []
const signals: Array<() => unknown> = []
let currentEffect: Effect | undefined

function createEffect(run: () => void) {
  const effect: Effect = { cleanups: [], disposed: false }
  effects.push(effect)
  const previous = currentEffect
  currentEffect = effect
  try {
    run()
  } finally {
    currentEffect = previous
  }
}

function createSignal<T>(initial: T): [Accessor<T>, Setter<T>] {
  let value = initial
  const read = () => value
  signals.push(read)
  return [read, (next) => {
    value = typeof next === "function" ? (next as (previous: T) => T)(value) : next
  }]
}

function onCleanup(cleanup: () => void) {
  if (!currentEffect) throw new Error("onCleanup called outside an effect")
  currentEffect.cleanups.push(cleanup)
}

function createMemo<T>(run: () => T): Accessor<T> {
  return run
}

function batch(fn: () => void) {
  fn()
}

function disposeEffect(effect: Effect) {
  if (effect.disposed) return
  effect.disposed = true
  for (let index = effect.cleanups.length - 1; index >= 0; index--) effect.cleanups[index]()
}

const { jsxRuntime } = vi.hoisted(() => {
  const jsx = (type: unknown, props: unknown) => ({ type, props })
  return { jsxRuntime: { jsx, jsxs: jsx, jsxDEV: jsx, Fragment: Symbol("Fragment") } }
})

vi.mock("@opentui/solid", () => jsxRuntime)
vi.mock("@opentui/solid/jsx-runtime", () => jsxRuntime)
vi.mock("@opentui/solid/jsx-dev-runtime", () => jsxRuntime)

const { createTuiController } = await import("./tui-controller")

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function snapshot(updatedAt: number, usedRatio = 0.25): Snapshot {
  return {
    status: "ok",
    data: {
      fiveHour: { usedRatio, resetTime: null },
      monthTotal: null,
      monthCode: null,
    },
    updatedAt,
  }
}

async function flush() {
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

async function flushPromises() {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

type ApiCall = {
  input: { force: boolean; providerID: string }
  options: { location: { directory: string } | undefined; signal: AbortSignal }
  result: Deferred<Snapshot>
}

type RenderedSlot = {
  type: unknown
  props: { when: boolean | string; children: unknown }
}

type Harness = {
  calls: ApiCall[]
  alerts: Array<{ title: string; message: string }>
  mount: () => () => void
  rendered: () => RenderedSlot
  runCommand: () => Promise<void>
  setProvider: (providerID: string) => void
  snapshot: () => Snapshot
  now: () => number
  emitPluginUpdated: () => void
  pluginUpdatedListenerCount: () => number
  disposeController: () => void
  cleanup: () => void
}

let harness: Harness | undefined

async function createHarness(options: {
  config?: { showWhenInactive: boolean }
  location?: { directory: string }
} = {}): Promise<Harness> {
  const config = options.config ?? { showWhenInactive: false }
  const calls: ApiCall[] = []
  const alerts: Array<{ title: string; message: string }> = []
  const pluginUpdatedListeners = new Set<() => void>()
  let providerID = "kimi-code-plan-global"
  let render!: () => unknown
  let lastRender!: RenderedSlot
  let runCommand!: () => Promise<void>
  const disposers: Array<() => void> = []

  const deps: TuiControllerDeps = {
    config,
    i18n: {
      title: "Kimi subscription",
      command: "Refresh usage",
      details: (current) => current.updatedAt === null ? current.status : `${current.status}:${current.updatedAt}`,
      compactDetails: () => "compact details",
    },
    api: {
      get: (input, opts) => {
        const result = deferred<Snapshot>()
        calls.push({ input, options: { location: opts.location, signal: opts.signal! }, result })
        return result.promise
      },
    },
    data: {
      location: { default: () => ({ directory: "/test" }) },
      on: (type, listener) => {
        if (type !== "plugin.updated") throw new Error(`unexpected event: ${type}`)
        pluginUpdatedListeners.add(listener)
        return () => { pluginUpdatedListeners.delete(listener) }
      },
    },
    keymap: {
      layer: (register) => {
        const command = register().commands.find(({ id }) => id === "kimi-usage.show")
        if (!command) throw new Error("kimi-usage.show was not registered")
        runCommand = command.run
      },
    },
    location: options.location,
    theme: { text: { base: "base", muted: "muted" } } as unknown as TuiControllerDeps["theme"],
    ui: {
      dialog: { alert: async (alert) => { alerts.push(alert) } },
      model: { current: () => ({ providerID }) },
      slot: (claim) => {
        render = claim.render
        return () => {}
      },
    },
    createSignal,
    createMemo,
    batch,
    createEffect,
    onCleanup,
    Show: ((props: { children?: unknown }) => props.children) as TuiControllerDeps["Show"],
    startDisplayClock,
  }

  const dispose = createTuiController(deps)

  const current: Harness = {
    calls,
    alerts,
    mount: () => {
      const start = effects.length
      lastRender = render() as RenderedSlot
      const created = effects.slice(start)
      const dispose = () => {
        for (let index = created.length - 1; index >= 0; index--) disposeEffect(created[index])
      }
      disposers.push(dispose)
      return dispose
    },
    rendered: () => lastRender,
    runCommand: () => runCommand(),
    setProvider: (next) => { providerID = next },
    snapshot: () => signals[0]() as Snapshot,
    now: () => signals[1]() as number,
    emitPluginUpdated: () => {
      for (const listener of [...pluginUpdatedListeners]) listener()
    },
    pluginUpdatedListenerCount: () => pluginUpdatedListeners.size,
    disposeController: () => {
      dispose()
    },
    cleanup: () => {
      for (let index = disposers.length - 1; index >= 0; index--) disposers[index]()
      dispose()
    },
  }
  return current
}

async function exhaustRpcUnavailable(current: Harness, start: number) {
  const delays = [250, 500, 1000, 2000]
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    const call = current.calls[start + attempt]
    if (!call) throw new Error(`missing RPC attempt ${start + attempt}`)
    call.result.reject({ type: "rpc.unavailable", message: "RPC is unavailable: kimi-usage" })
    await flushPromises()
    if (attempt < delays.length) {
      vi.advanceTimersByTime(delays[attempt])
      await flushPromises()
    }
  }
  expect(current.calls).toHaveLength(start + delays.length + 1)
}

afterEach(() => {
  harness?.cleanup()
  harness = undefined
  effects.length = 0
  signals.length = 0
  currentEffect = undefined
})

afterAll(() => {
  vi.restoreAllMocks()
})

test("same-provider remount preserves loaded data and stale fallback", async () => {
  harness = await createHarness()
  const loaded = snapshot(1234)
  const disposeFirst = harness.mount()
  expect(harness.calls).toHaveLength(1)
  harness.calls[0].result.resolve(loaded)
  await flush()
  expect(harness.snapshot()).toEqual(loaded)

  disposeFirst()
  harness.mount()
  expect(harness.calls).toHaveLength(2)
  expect(harness.calls[1].input.force).toBe(false)
  expect(harness.snapshot()).toEqual(loaded)

  harness.calls[1].result.reject(new Error("network down"))
  await flush()
  expect(harness.snapshot()).toEqual({ ...loaded, status: "unavailable" })
})

test("old cleanup cannot cancel a new instance refresh", async () => {
  harness = await createHarness()
  const disposeOld = harness.mount()
  const oldRequest = harness.calls[0]
  harness.mount()
  const newRequest = harness.calls[1]
  expect(newRequest).toBeDefined()

  disposeOld()
  const loaded = snapshot(5678, 0.5)
  newRequest.result.resolve(loaded)
  await flush()
  expect(harness.snapshot()).toEqual(loaded)

  oldRequest.result.resolve(snapshot(9999, 0.75))
  await flush()
  expect(harness.snapshot()).toEqual(loaded)
})

test("old instance cleanup suppresses its own late response", async () => {
  harness = await createHarness()
  const disposeOld = harness.mount()
  const request = harness.calls[0]
  const initial = harness.snapshot()

  disposeOld()
  request.result.resolve(snapshot(2468))
  await flush()
  expect(harness.snapshot()).toEqual(initial)
})

test("manual retry survives a sidebar remount and cannot overwrite its newer result", async () => {
  vi.useFakeTimers()
  try {
    harness = await createHarness()
    const disposeOld = harness.mount()
    const running = harness.runCommand()
    expect(harness.calls).toHaveLength(2)

    harness.calls[1].result.reject({ type: "rpc.unavailable" })
    await flushPromises()
    disposeOld()
    harness.mount()
    expect(harness.calls).toHaveLength(3)

    const background = snapshot(2000, 0.5)
    harness.calls[2].result.resolve(background)
    await flushPromises()
    expect(harness.snapshot()).toEqual(background)

    vi.advanceTimersByTime(250)
    await flushPromises()
    expect(harness.calls).toHaveLength(4)
    const manual = snapshot(3000, 0.75)
    harness.calls[3].result.resolve(manual)
    await running

    expect(harness.alerts.map(({ message }) => message)).toEqual(["ok:3000"])
    expect(harness.snapshot()).toEqual(background)
  } finally {
    vi.useRealTimers()
  }
})

test("manual publishes only for the active provider and does not reuse another provider snapshot", async () => {
  harness = await createHarness()
  harness.mount()
  const active = snapshot(1000)
  harness.calls[0].result.resolve(active)
  await flush()

  harness.setProvider("kimi-code-plan-cn")
  const mismatchedSuccess = harness.runCommand()
  expect(harness.calls[1].input.providerID).toBe("kimi-code-plan-cn")
  harness.calls[1].result.resolve(snapshot(2000))
  await mismatchedSuccess
  expect(harness.alerts[0].message).toBe("ok:2000")
  expect(harness.snapshot()).toEqual(active)

  const mismatchedFailure = harness.runCommand()
  harness.calls[2].result.reject(new Error("network down"))
  await mismatchedFailure
  expect(harness.alerts[1].message).toBe("unavailable")
  expect(harness.snapshot()).toEqual(active)

  harness.setProvider("kimi-code-plan-global")
  const matching = harness.runCommand()
  const current = snapshot(3000)
  harness.calls[3].result.resolve(current)
  await matching
  expect(harness.alerts[2].message).toBe("ok:3000")
  expect(harness.snapshot()).toEqual(current)
})

test("dispose during a manual RPC suppresses both publication and alert", async () => {
  harness = await createHarness()
  harness.mount()
  const initial = harness.snapshot()
  const running = harness.runCommand()

  harness.cleanup()
  harness.calls[1].result.resolve(snapshot(4000))
  await running

  expect(harness.alerts).toEqual([])
  expect(harness.snapshot()).toEqual(initial)
})

test("a failed initial attempt keeps the next initial refresh forced", async () => {
  harness = await createHarness()
  const disposeFirst = harness.mount()
  harness.calls[0].result.reject(new Error("network down"))
  await flush()

  disposeFirst()
  const disposeSecond = harness.mount()
  expect(harness.calls).toHaveLength(2)
  expect(harness.calls[1].input.force).toBe(true)

  harness.calls[1].result.resolve(snapshot(5000))
  await flush()
  disposeSecond()
})

test("a cancelled initial success does not consume force for later attempts", async () => {
  harness = await createHarness()
  const disposeFirst = harness.mount()
  const cancelled = harness.calls[0]
  disposeFirst()

  const disposeSecond = harness.mount()
  expect(harness.calls[1].input.force).toBe(true)
  cancelled.result.resolve(snapshot(6000))
  await flush()
  harness.calls[1].result.reject(new Error("network down"))
  await flush()

  disposeSecond()
  const disposeThird = harness.mount()
  expect(harness.calls).toHaveLength(3)
  expect(harness.calls[2].input.force).toBe(true)
  harness.calls[2].result.resolve(snapshot(7000))
  await flush()
  disposeThird()
})

test("a resolved non-ok initial snapshot still completes the initial refresh", async () => {
  harness = await createHarness()
  const disposeFirst = harness.mount()
  const resolved = { ...snapshot(8000), status: "unavailable" }
  harness.calls[0].result.resolve(resolved)
  await flush()
  expect(harness.snapshot()).toEqual(resolved)

  disposeFirst()
  const disposeSecond = harness.mount()
  expect(harness.calls[1].input.force).toBe(false)
  harness.calls[1].result.resolve(snapshot(9000))
  await flush()
  disposeSecond()
})

test("plugin.updated retries exhausted rpc.unavailable without duplicates until recovery succeeds", async () => {
  vi.useFakeTimers()
  try {
    harness = await createHarness()
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(0)

    harness.mount()
    expect(harness.calls).toHaveLength(1)
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(1)
    await exhaustRpcUnavailable(harness, 0)

    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(6)
    expect(harness.calls[5].input.force).toBe(true)
    harness.emitPluginUpdated()
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(6)

    await exhaustRpcUnavailable(harness, 5)
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(11)
    expect(harness.calls[10].input.force).toBe(true)

    const recovered = snapshot(10_000)
    harness.calls[10].result.resolve(recovered)
    await flushPromises()
    expect(harness.snapshot()).toEqual(recovered)

    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(11)
  } finally {
    vi.useRealTimers()
  }
})

test("plugin.updated cannot recover a cleaned-up effect", async () => {
  vi.useFakeTimers()
  try {
    harness = await createHarness()
    const dispose = harness.mount()
    await exhaustRpcUnavailable(harness, 0)
    expect(harness.pluginUpdatedListenerCount()).toBe(1)

    dispose()
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(5)
  } finally {
    vi.useRealTimers()
  }
})

test("setup disposal unsubscribes plugin.updated recovery", async () => {
  vi.useFakeTimers()
  try {
    harness = await createHarness()
    harness.mount()
    await exhaustRpcUnavailable(harness, 0)
    expect(harness.pluginUpdatedListenerCount()).toBe(1)

    harness.cleanup()
    expect(harness.pluginUpdatedListenerCount()).toBe(0)
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(5)
  } finally {
    vi.useRealTimers()
  }
})

test("manual rpc.unavailable for the active provider arms recovery tied to the polling effect", async () => {
  vi.useFakeTimers()
  try {
    harness = await createHarness()
    const dispose = harness.mount()
    expect(harness.calls).toHaveLength(1)

    const running = harness.runCommand()
    expect(harness.calls).toHaveLength(2)

    // The manual request exhausts its rpc.unavailable retries before arming.
    await exhaustRpcUnavailable(harness, 1)
    await running

    // (1) Recovery is armed: plugin.updated fires a fresh forced get.
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(7)
    expect(harness.calls[6].input.force).toBe(true)
    expect(harness.calls[6].input.providerID).toBe("kimi-code-plan-global")

    // Resolve the recovery get with a non-rpc failure so its inFlight flag resets
    // while recovery itself stays armed. This keeps the next assertion meaningful.
    harness.calls[6].result.reject(new Error("network down"))
    await flushPromises()

    // (2) Disposing the polling effect clears recovery via the effect's identity
    // check, so plugin.updated no longer triggers a new get.
    dispose()
    harness.emitPluginUpdated()
    expect(harness.calls).toHaveLength(7)
  } finally {
    vi.useRealTimers()
  }
})

test("publishing a snapshot refreshes now", async () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(1_000_000)
    harness = await createHarness()
    harness.mount()
    expect(harness.now()).toBe(1_000_000)

    // Stay below the 60s display-clock interval so only publication can update now.
    vi.advanceTimersByTime(30_000)
    expect(harness.now()).toBe(1_000_000)

    const loaded = snapshot(60_000)
    harness.calls[0].result.resolve(loaded)
    await flushPromises()

    expect(harness.snapshot()).toEqual(loaded)
    expect(harness.now()).toBe(1_030_000)
  } finally {
    vi.useRealTimers()
  }
})

test("compact mode refreshes now without a display clock", async () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(2_000_000)
    harness = await createHarness({ config: { showWhenInactive: true } })
    harness.setProvider("anthropic")
    vi.setSystemTime(2_030_000)
    harness.mount()

    expect(harness.calls).toHaveLength(1)
    expect(harness.calls[0].input.providerID).toBe("kimi-code-plan-global")
    expect(harness.now()).toBe(2_000_000)

    const loaded = snapshot(30_000)
    harness.calls[0].result.resolve(loaded)
    await flushPromises()

    expect(harness.snapshot()).toEqual(loaded)
    expect(harness.now()).toBe(2_030_000)
  } finally {
    vi.useRealTimers()
  }
})

test("background and manual refresh pass the working-directory location to api.get", async () => {
  harness = await createHarness()
  harness.mount()
  const running = harness.runCommand()
  expect(harness.calls).toHaveLength(2)
  expect(harness.calls[0].options.location).toEqual({ directory: "/test" })
  expect(harness.calls[1].options.location).toEqual({ directory: "/test" })
  harness.calls[0].result.resolve(snapshot(1))
  harness.calls[1].result.resolve(snapshot(2))
  await running
})

test("a ctx.location override takes precedence over data.location.default", async () => {
  harness = await createHarness({ location: { directory: "/override" } })
  harness.mount()
  expect(harness.calls[0].options.location).toEqual({ directory: "/override" })
})

test("slot visibility: inactive providers are hidden when showWhenInactive is disabled", async () => {
  harness = await createHarness({ config: { showWhenInactive: false } })
  harness.setProvider("anthropic")
  harness.mount()
  expect(harness.rendered().props.when).toBe(false)
})

test("slot visibility: compact mode shows loading but hides missing_key and unauthorized", async () => {
  harness = await createHarness({ config: { showWhenInactive: true } })
  harness.setProvider("anthropic")
  harness.mount()
  expect(harness.rendered().props.when).toBe(true)

  harness.calls[0].result.resolve({ status: "missing_key", data: null, updatedAt: null })
  await flush()
  harness.mount()
  expect(harness.rendered().props.when).toBe(false)

  harness.calls[1].result.resolve({ status: "unauthorized", data: null, updatedAt: null })
  await flush()
  harness.mount()
  expect(harness.rendered().props.when).toBe(false)
})

test("sidebar slot renders the root box without top padding", async () => {
  harness = await createHarness()
  harness.mount()
  const rootBox = harness.rendered().props.children as { type: unknown; props: Record<string, unknown> }
  expect(rootBox.type).toBe("box")
  expect(rootBox.props.flexDirection).toBe("column")
  expect(rootBox.props).not.toHaveProperty("paddingTop")
})

test("background api.get calls receive an AbortSignal", async () => {
  harness = await createHarness()
  harness.mount()
  expect(harness.calls).toHaveLength(1)
  const signal = harness.calls[0].options.signal
  expect(signal).toBeInstanceOf(AbortSignal)
  expect(signal.aborted).toBe(false)
})

test("background api.get signal aborts after effect cleanup", async () => {
  harness = await createHarness()
  const dispose = harness.mount()
  const signal = harness.calls[0].options.signal
  expect(signal.aborted).toBe(false)
  dispose()
  expect(signal.aborted).toBe(true)
})

test("background api.get signal aborts after full cleanup", async () => {
  harness = await createHarness()
  harness.mount()
  const signal = harness.calls[0].options.signal
  expect(signal.aborted).toBe(false)
  harness.cleanup()
  expect(signal.aborted).toBe(true)
})

test("disposing the controller aborts the background effect's signal without effect cleanup", async () => {
  harness = await createHarness()
  harness.mount()
  expect(harness.calls).toHaveLength(1)
  expect(harness.calls[0].options.signal.aborted).toBe(false)
  harness.disposeController()
  expect(harness.calls[0].options.signal.aborted).toBe(true)
})

test("manual command api.get signal aborts after setup disposal", async () => {
  harness = await createHarness()
  harness.mount()
  const running = harness.runCommand()
  expect(harness.calls).toHaveLength(2)
  const manualSignal = harness.calls[1].options.signal
  expect(manualSignal).toBeInstanceOf(AbortSignal)
  expect(manualSignal.aborted).toBe(false)
  harness.cleanup()
  expect(manualSignal.aborted).toBe(true)
  harness.calls[1].result.resolve(snapshot(4000))
  await running
  expect(harness.alerts).toEqual([])
})
