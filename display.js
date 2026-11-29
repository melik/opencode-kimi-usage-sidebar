export function quotaBar(remainingPercent) {
  const empty = Math.max(0, Math.min(10, Math.round(remainingPercent / 10)))
  return "■".repeat(10 - empty) + "□".repeat(empty)
}
