import type { JSX } from "@opentui/solid"
import type { RGBA } from "@opentui/core"
import { type Snapshot } from "./i18n"
import { shouldHide } from "./config"
import { REFRESH_INTERVAL_MS, createInitialRefreshPolicy, isRpcUnavailable, retryOnRpcUnavailable } from "./refresh"

const kimiProvider = (providerID: string | undefined) =>
  providerID === "kimi-code-plan-cn" || providerID === "kimi-code-plan-global" ? providerID : undefined

const DEFAULT_KIMI_PROVIDER = "kimi-code-plan-global"

export type Accessor<T> = () => T
export type Setter<T> = (next: T | ((previous: T) => T)) => void

export interface TuiControllerDeps {
  readonly config: { showWhenInactive: boolean }
  readonly i18n: {
    readonly title: string
    readonly command: string
    readonly details: (snapshot: Snapshot, now?: number) => string
    readonly compactDetails: (snapshot: Snapshot, now?: number) => string
  }
  readonly api: {
    get(
      input: { force: boolean; providerID: string },
      options: { location?: { directory: string }; signal?: AbortSignal },
    ): Promise<Snapshot>
  }
  readonly data: {
    on(type: "plugin.updated", handler: () => void): () => void
    location: { default(): { directory: string } }
  }
  readonly ui: {
    dialog: { alert(input: { title: string; message: string }): Promise<void> }
    model: { current(): { providerID?: string } | undefined }
    slot(claim: { append: string; render(): unknown }): () => void
  }
  readonly keymap: {
    layer(register: () => { mode: string; commands: Array<{ id: string; run: () => Promise<void> }> }): void
  }
  readonly location?: { directory: string }
  readonly theme: { text: { base: RGBA; muted: RGBA } }
  readonly createSignal: <T>(initial: T) => [Accessor<T>, Setter<T>]
  readonly createMemo: <T>(run: () => T) => Accessor<T>
  readonly batch: (fn: () => void) => void
  readonly createEffect: (run: () => void) => void
  readonly onCleanup: (cleanup: () => void) => void
  readonly Show: (props: { when: unknown; children?: unknown }) => JSX.Element
  readonly startDisplayClock: (update: () => void) => () => void
}

export function createTuiController(deps: TuiControllerDeps): () => void {
  const {
    config,
    i18n,
    api,
    data,
    ui,
    keymap,
    location,
    theme,
    createSignal,
    createMemo,
    batch,
    createEffect,
    onCleanup,
    Show,
    startDisplayClock,
  } = deps
  const [snapshot, setSnapshot] = createSignal<Snapshot>({ status: "loading", data: null, updatedAt: null })
  const [now, setNow] = createSignal(Date.now())
  const initialRefresh = createInitialRefreshPolicy()
  let disposed = false
  let sequence = 0
  let lastKimi: string | undefined
  let activeProvider: string | undefined
  let recovery: {
    providerID: string
    isEffectCancelled: () => boolean
    signal?: AbortSignal
    inFlight: boolean
  } | undefined
  let activeEffect: { isEffectCancelled: () => boolean; signal?: AbortSignal } | undefined
  const disposeController = new AbortController()
  const rpcLocation = () => {
    const current = location ?? data.location.default()
    return current?.directory ? { directory: current.directory } : undefined
  }
  async function refresh(force = false, providerID: string, isEffectCancelled: () => boolean = () => false, manual = false, signal?: AbortSignal) {
    const request = ++sequence
    const isCancelled = () => disposed || (!manual && request !== sequence) || isEffectCancelled()
    const canPublish = () => !disposed && request === sequence && !isEffectCancelled() && (!manual || providerID === activeProvider)
    try {
      const next = await retryOnRpcUnavailable(
        () => api.get({ force, providerID }, { location: rpcLocation(), signal }),
        { isCancelled, signal },
      )
      if (canPublish()) {
        initialRefresh.markDone(providerID)
        if (recovery?.providerID === providerID) recovery = undefined
        batch(() => {
          setNow(Date.now())
          setSnapshot(next)
        })
      }
      return next
    } catch (error) {
      const effectContext = manual ? activeEffect : { isEffectCancelled, signal }
      if (effectContext && isRpcUnavailable(error) && canPublish()) {
        if (recovery?.providerID !== providerID || recovery.isEffectCancelled !== effectContext.isEffectCancelled) {
          recovery = { providerID, isEffectCancelled: effectContext.isEffectCancelled, signal: effectContext.signal, inFlight: false }
        }
      }
      const next: Snapshot = manual && providerID !== activeProvider
        ? { status: "unavailable", data: null, updatedAt: null }
        : { ...snapshot(), status: "unavailable" }
      if (canPublish()) {
        batch(() => {
          setNow(Date.now())
          setSnapshot(next)
        })
      }
      return next
    }
  }

  const unsubscribe = data.on("plugin.updated", () => {
    const pending = recovery
    if (disposed || !pending || pending.inFlight || pending.isEffectCancelled() || activeProvider !== pending.providerID) return
    pending.inFlight = true
    void refresh(initialRefresh.shouldForce(pending.providerID), pending.providerID, pending.isEffectCancelled, false, pending.signal).finally(() => {
      if (recovery === pending) pending.inFlight = false
    })
  })

  keymap.layer(() => ({
    mode: "global",
    commands: [{
      id: "kimi-usage.show",
      title: i18n.command,
      slash: { name: "kimi-usage" },
      palette: true,
      run: async () => {
        const provider = kimiProvider(ui.model.current()?.providerID) ?? lastKimi ?? DEFAULT_KIMI_PROVIDER
        const current = await refresh(true, provider, () => false, true, disposeController.signal)
        if (disposed) return
        await ui.dialog.alert({ title: i18n.title, message: i18n.details(current) })
      },
    }],
  }))

  const remove = ui.slot({
    append: "sidebar.content",
    render: () => {
      const { title } = i18n
      const selected = createMemo(() => kimiProvider(ui.model.current()?.providerID))
      const hidden = createMemo(() => shouldHide(config, selected()))
      const effective = createMemo(() => selected() ?? lastKimi ?? DEFAULT_KIMI_PROVIDER)
      const countdownActive = createMemo(() => {
        const snap = snapshot()
        const data = snap.data
        if (snap.status !== "ok" || !data) return false
        if (data.monthTotal != null && data.monthTotal.usedRatio >= 1) return false
        const reset = data.fiveHour.resetTime ? Date.parse(data.fiveHour.resetTime) : NaN
        return data.fiveHour.usedRatio > 0.5 && reset > now()
      })

      createEffect(() => {
        const provider = selected()
        if (provider) lastKimi = provider
      })

      createEffect(() => {
        let cancelled = false
        const isEffectCancelled = () => cancelled
        if (hidden()) {
          onCleanup(() => {
            cancelled = true
          })
          return
        }
        const effectController = new AbortController()
        const abortOnDispose = () => effectController.abort()
        if (disposeController.signal.aborted) {
          effectController.abort()
        } else {
          disposeController.signal.addEventListener("abort", abortOnDispose, { once: true })
        }
        const provider = effective()
        if (activeProvider !== provider) {
          activeProvider = provider
          setSnapshot({ status: "loading", data: null, updatedAt: null })
        }
        if (recovery && recovery.isEffectCancelled !== isEffectCancelled) recovery = undefined
        activeEffect = { isEffectCancelled, signal: effectController.signal }
        void refresh(initialRefresh.shouldForce(provider), provider, isEffectCancelled, false, effectController.signal)
        const timer = setInterval(() => void refresh(false, provider, isEffectCancelled, false, effectController.signal), REFRESH_INTERVAL_MS)
        onCleanup(() => {
          cancelled = true
          disposeController.signal.removeEventListener("abort", abortOnDispose)
          effectController.abort()
          if (recovery?.isEffectCancelled === isEffectCancelled) recovery = undefined
          if (activeEffect?.isEffectCancelled === isEffectCancelled) activeEffect = undefined
          clearInterval(timer)
        })
      })

      createEffect(() => {
        const provider = selected()
        if (!provider || !countdownActive()) return
        const stopClock = startDisplayClock(() => setNow(Date.now()))
        onCleanup(() => stopClock())
      })

      return (
        <Show when={!hidden() && (selected() || (snapshot().status !== "missing_key" && snapshot().status !== "unauthorized"))}>
          <box flexDirection="column">
            <text fg={theme.text.base}><b>{title}</b></text>
            <text fg={theme.text.muted}>
              {selected() ? i18n.details(snapshot(), now()) : i18n.compactDetails(snapshot(), now())}
            </text>
          </box>
        </Show>
      )
    },
  })
  return () => {
    disposed = true
    disposeController.abort()
    recovery = undefined
    activeEffect = undefined
    unsubscribe()
    remove()
  }
}
