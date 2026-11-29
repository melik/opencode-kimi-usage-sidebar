import { afterAll, afterEach, expect, test, vi } from "vitest"
// @ts-expect-error - bun resolves the "solid-js" entry to its server build (createEffect no-op);
// the client build subpath ships no type declarations.
import { batch, createEffect, createMemo, createRoot, createSignal, onCleanup, Show } from "solid-js/dist/solid.js"
import { type Snapshot } from "./i18n"
import type { Accessor, Setter, TuiControllerDeps } from "./tui-controller"

// The memoization refactor is only observable under a real reactive graph, so this
// dedicated file mounts the controller with the client solid-js primitives and a
// reactive ui.model.current(). The plain description-object JSX runtime below is
// irrelevant to the effects under test: api.get call counts, AbortSignals, and clock
// start/stop. solid-js resolves to its server build under bun's node condition (where
// createEffect is a no-op), so the client build is imported directly.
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

type ApiCall = {
  input: { force: boolean; providerID: string }
  options: { location: { directory: string } | undefined; signal: AbortSignal }
  result: Deferred<Snapshot>
}

type Model = { providerID: string; modelID: string }

type ReactiveHarness = {
  calls: ApiCall[]
  controllerSignals: Array<() => unknown>
  readonly clockStarts: number
  readonly clockStops: number
  readonly renderRuns: () => number
  runCommand: () => Promise<void>
  setProvider: (providerID: string) => void
  setModelID: (modelID: string) => void
  dispose: () => void
}

// solid's createEffect is deferred, so flush the scheduler before asserting.
async function flush() {
  await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function createReactiveHarness(
  config: { showWhenInactive: boolean } = { showWhenInactive: true },
  initial: Model = { providerID: "kimi-code-plan-global", modelID: "kimi-latest" },
  options: { batch?: TuiControllerDeps["batch"]; trackRenderRuns?: boolean } = {},
): ReactiveHarness {
  const [model, setModel] = createSignal(initial) as [Accessor<Model>, Setter<Model>]
  // The controller's snapshot/now signals are internal; a wrapped createSignal exposes
  // them only when a test opts into render-run accounting.
  const controllerSignals: Array<() => unknown> = []
  const controllerCreateSignal = (<T,>(value: T) => {
    const pair = createSignal(value) as [Accessor<T>, Setter<T>]
    controllerSignals.push(() => pair[0]())
    return pair
  }) as TuiControllerDeps["createSignal"]
  const calls: ApiCall[] = []
  let clockStarts = 0
  let clockStops = 0
  let renderRuns = 0
  let render!: () => unknown
  let runCommand!: () => Promise<void>
  let disposeRoot!: () => void

  const deps: TuiControllerDeps = {
    config,
    i18n: {
      title: "Kimi subscription",
      command: "Refresh usage",
      details: () => "details",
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
      on: () => () => {},
    },
    keymap: {
      layer: (register) => {
        const command = register().commands.find(({ id }) => id === "kimi-usage.show")
        if (!command) throw new Error("kimi-usage.show was not registered")
        runCommand = command.run
      },
    },
    location: undefined,
    theme: { text: { base: "base", muted: "muted" } } as unknown as TuiControllerDeps["theme"],
    ui: {
      dialog: { alert: async () => {} },
      model: { current: () => model() },
      slot: (claim) => {
        render = claim.render
        return () => {}
      },
    },
    createSignal: options.trackRenderRuns ? controllerCreateSignal : createSignal,
    createEffect,
    createMemo,
    batch: options.batch ?? batch,
    onCleanup,
    Show,
    startDisplayClock: (update) => {
      clockStarts += 1
      update()
      return () => {
        clockStops += 1
      }
    },
  }

  const controllerDispose = createRoot((dispose: () => void) => {
    disposeRoot = dispose
    const disposeController = createTuiController(deps)
    render()
    if (options.trackRenderRuns) {
      createEffect(() => {
        renderRuns += 1
        controllerSignals[0]?.()
        controllerSignals[1]?.()
      })
    }
    return disposeController
  })

  return {
    calls,
    controllerSignals,
    get clockStarts() {
      return clockStarts
    },
    get clockStops() {
      return clockStops
    },
    renderRuns: () => renderRuns,
    runCommand: () => runCommand(),
    setProvider: (providerID) => setModel((m) => ({ ...m, providerID })),
    setModelID: (modelID) => setModel((m) => ({ ...m, modelID })),
    dispose: () => {
      controllerDispose()
      disposeRoot()
    },
  }
}

let harness: ReactiveHarness | undefined

afterEach(() => {
  harness?.dispose()
  harness = undefined
})

afterAll(() => {
  vi.restoreAllMocks()
})

test("switching between non-Kimi providers does not re-run the polling effect", async () => {
  harness = createReactiveHarness({ showWhenInactive: true }, { providerID: "anthropic", modelID: "claude-opus" })
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(harness.calls[0].input.providerID).toBe("kimi-code-plan-global")
  const signal = harness.calls[0].options.signal
  expect(signal.aborted).toBe(false)
  expect(harness.clockStarts).toBe(0)

  harness.setProvider("openai")
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(signal.aborted).toBe(false)

  harness.setProvider("deepseek")
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(signal.aborted).toBe(false)
  expect(harness.clockStarts).toBe(0)
})

test("changing modelID/variant with the same providerID does not re-run the polling effect", async () => {
  harness = createReactiveHarness({ showWhenInactive: true }, { providerID: "anthropic", modelID: "claude-opus" })
  await flush()
  expect(harness.calls).toHaveLength(1)
  const signal = harness.calls[0].options.signal

  harness.setModelID("claude-sonnet-4")
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(signal.aborted).toBe(false)

  harness.setModelID("claude-sonnet-4.5")
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(signal.aborted).toBe(false)
})

test("switching between Kimi providers re-runs the polling effect", async () => {
  harness = createReactiveHarness({ showWhenInactive: true })
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(harness.calls[0].input.providerID).toBe("kimi-code-plan-global")
  const first = harness.calls[0].options.signal

  harness.setProvider("kimi-code-plan-cn")
  await flush()
  expect(harness.calls).toHaveLength(2)
  expect(harness.calls[1].input.providerID).toBe("kimi-code-plan-cn")
  expect(first.aborted).toBe(true)

  const second = harness.calls[1].options.signal
  harness.setProvider("kimi-code-plan-global")
  await flush()
  expect(harness.calls).toHaveLength(3)
  expect(harness.calls[2].input.providerID).toBe("kimi-code-plan-global")
  expect(second.aborted).toBe(true)
})

test("compact mode toggling Kimi to non-Kimi keeps the polled provider and does not abort", async () => {
  harness = createReactiveHarness({ showWhenInactive: true })
  await flush()
  expect(harness.calls).toHaveLength(1)
  const signal = harness.calls[0].options.signal
  expect(signal.aborted).toBe(false)

  // Kimi -> non-Kimi: effective stays kimi-code-plan-global, poll is not interrupted.
  harness.setProvider("anthropic")
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(signal.aborted).toBe(false)

  // Back to the same Kimi provider: polled provider is unchanged.
  harness.setProvider("kimi-code-plan-global")
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(signal.aborted).toBe(false)

  // The snapshot stays loading, so there is no active countdown to time; the clock stays off.
  expect(harness.clockStarts).toBe(0)
  expect(harness.clockStops).toBe(0)
})

test("the display clock runs only while a countdown is active", async () => {
  const resetTime = new Date(Date.now() + 3_600_000).toISOString()
  const activeCountdown: Snapshot = {
    status: "ok",
    data: {
      fiveHour: { usedRatio: 0.6, resetTime },
      monthTotal: null,
      monthCode: null,
    },
    updatedAt: Date.now(),
  }
  const noCountdown: Snapshot = {
    status: "ok",
    data: { fiveHour: { usedRatio: 0.4, resetTime: null }, monthTotal: null, monthCode: null },
    updatedAt: Date.now(),
  }

  harness = createReactiveHarness({ showWhenInactive: true })
  await flush()
  expect(harness.calls).toHaveLength(1)
  expect(harness.clockStarts).toBe(0)

  // (a) A resolved active countdown starts the display clock exactly once.
  harness.calls[0].result.resolve(activeCountdown)
  await flush()
  expect(harness.clockStarts).toBe(1)
  expect(harness.clockStops).toBe(0)

  // (b) A non-countdown snapshot stops it. The manual command publishes a second
  // snapshot without resetting the polled provider to loading.
  const manual = harness.runCommand()
  expect(harness.calls).toHaveLength(2)
  harness.calls[1].result.resolve(noCountdown)
  await flush()
  await manual
  expect(harness.clockStarts).toBe(1)
  expect(harness.clockStops).toBe(1)

  // usedRatio exactly 0.5 (not > 0.5) and a non-ok status never start the clock.
  const boundaries: Snapshot[] = [
    {
      status: "ok",
      data: { fiveHour: { usedRatio: 0.5, resetTime }, monthTotal: null, monthCode: null },
      updatedAt: Date.now(),
    },
    {
      status: "unavailable",
      data: { fiveHour: { usedRatio: 0.6, resetTime }, monthTotal: null, monthCode: null },
      updatedAt: Date.now(),
    },
  ]
  for (const boundary of boundaries) {
    const local = createReactiveHarness({ showWhenInactive: true })
    try {
      await flush()
      local.calls[0].result.resolve(boundary)
      await flush()
      expect(local.clockStarts).toBe(0)
    } finally {
      local.dispose()
    }
  }
})

const batchedResponse: Snapshot = {
  status: "ok",
  data: { fiveHour: { usedRatio: 0.5, resetTime: null }, monthTotal: null, monthCode: null },
  updatedAt: 123,
}

test("a resolved refresh batches setNow+setSnapshot into a single render pass", async () => {
  // Drive the same resolved response through the real batch and through an identity
  // no-op, counting render passes that read both controller signals.
  const measure = async (batchImpl: TuiControllerDeps["batch"]) => {
    const local = createReactiveHarness(undefined, undefined, { batch: batchImpl, trackRenderRuns: true })
    try {
      await flush()
      const atMount = local.renderRuns()
      local.calls[0].result.resolve(batchedResponse)
      await flush()
      return { atMount, afterResponse: local.renderRuns() }
    } finally {
      local.dispose()
    }
  }

  const unbatched = await measure((fn) => fn())
  const batched = await measure(batch)

  // Unbatched: setNow and setSnapshot each schedule a pass. Batched: one pass for both.
  expect(unbatched.atMount).toBe(1)
  expect(batched.atMount).toBe(1)
  expect(unbatched.afterResponse).toBe(3)
  expect(batched.afterResponse).toBe(2)
  expect(batched.afterResponse - batched.atMount).toBe(unbatched.afterResponse - unbatched.atMount - 1)
})
