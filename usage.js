const USAGE_URLS = {
  "kimi-code-plan-cn": "https://api.kimi.com/coding/v1/usages",
  "kimi-code-plan-global": "https://api.kimi.ai/coding/v1/usages",
}
// Must stay strictly below the TUI poll interval (setInterval(120_000) in tui-controller.tsx)
// with a margin covering first-request IPC/cold-start delay, so planned polls never hit stale cache.
const CACHE_MS = 115_000

function quota(value) {
  if (!value || typeof value !== "object") return null
  const raw = value.used_ratio
  if ((typeof raw !== "number" && typeof raw !== "string") || (typeof raw === "string" && !raw.trim())) return null
  const ratio = Number(raw)
  if (!Number.isFinite(ratio) || ratio < 0) return null
  const reset = typeof value.reset_time === "string" && Number.isFinite(Date.parse(value.reset_time))
    ? value.reset_time : null
  return { usedRatio: ratio, resetTime: reset }
}

export function parseUsage(payload) {
  const usages = payload?.usages
  if (!usages || typeof usages !== "object") throw new Error("invalid response")
  const fiveHour = quota(usages.limit_5h)
  if (!fiveHour) throw new Error("missing five-hour quota")
  return {
    fiveHour,
    monthTotal: quota(usages.limit_month_total),
    monthCode: quota(usages.limit_month_code),
  }
}

export function createUsageService({ getKey = () => process.env.KIMI_API_KEY, fetcher = fetch, now = Date.now } = {}) {
  const states = new Map()

  async function update(force = false, providerID = "kimi-code-plan-global") {
    if (!Object.hasOwn(USAGE_URLS, providerID)) throw new Error("unsupported provider")
    if (!states.has(providerID)) {
      states.set(providerID, { snapshot: { status: "loading", data: null, updatedAt: null }, lastAttempt: -Infinity, pending: undefined })
    }
    const state = states.get(providerID)
    if (state.pending) return state.pending
    if (!force && now() - state.lastAttempt < CACHE_MS) return state.snapshot
    state.lastAttempt = now()
    state.pending = (async () => {
      const key = getKey()
      if (!key) {
        state.snapshot = { ...state.snapshot, status: "missing_key" }
        return state.snapshot
      }
      try {
        const response = await fetcher(USAGE_URLS[providerID], {
          headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(8000),
        })
        if (!response.ok) {
          void response.body?.cancel()?.catch(() => {})
          state.snapshot = { ...state.snapshot, status: response.status === 401 || response.status === 403 ? "unauthorized" : "unavailable" }
          return state.snapshot
        }
        const data = parseUsage(await response.json())
        state.snapshot = { status: "ok", data, updatedAt: now() }
      } catch {
        state.snapshot = { ...state.snapshot, status: "unavailable" }
      }
      return state.snapshot
    })()
    try {
      return await state.pending
    } finally {
      state.pending = undefined
    }
  }

  return { update }
}
