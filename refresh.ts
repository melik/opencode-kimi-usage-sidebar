export const REFRESH_INTERVAL_MS = 120_000
export const RPC_UNAVAILABLE_DELAYS = [250, 500, 1000, 2000] as const

export function isRpcUnavailable(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("type" in error)) return false
  return (error as { type?: unknown }).type === "rpc.unavailable"
}

export function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError")
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const onAbort = () => {
      if (timer !== undefined) clearTimeout(timer)
      reject(abortError())
    }
    timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    signal?.addEventListener("abort", onAbort, { once: true })
  })
}

export async function retryOnRpcUnavailable<T>(
  run: () => Promise<T>,
  options: {
    readonly delays?: readonly number[]
    readonly isCancelled?: () => boolean
    readonly signal?: AbortSignal
    readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  } = {},
): Promise<T> {
  const delays = options.delays ?? RPC_UNAVAILABLE_DELAYS
  const isCancelled = options.isCancelled ?? (() => false)
  const { signal } = options
  const sleep = options.sleep ?? defaultSleep
  if (signal?.aborted) throw abortError()
  for (let attempt = 0; ; attempt++) {
    try {
      return await run()
    } catch (error) {
      if (!isRpcUnavailable(error) || attempt >= delays.length || isCancelled()) throw error
      if (signal?.aborted) throw error
      await sleep(delays[attempt], signal)
      if (isCancelled()) throw error
    }
  }
}

export function createInitialRefreshPolicy() {
  const done = new Set<string>()
  return {
    shouldForce: (providerID: string) => !done.has(providerID),
    markDone: (providerID: string) => { done.add(providerID) },
  }
}

export function startDisplayClock(update: () => void) {
  update()
  const timer = setInterval(update, 60_000)
  return () => clearInterval(timer)
}
