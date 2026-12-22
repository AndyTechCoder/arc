// Chromium reports process time in seconds across all cores. One fully
// occupied core adds one CPU second per second of elapsed wall time.
export const sampleInterval = 15_000
export interface CPUSample {
  pid: number
  created: number
  at: number
  seconds: number
}
export type CPUHistory = CPUSample & { busy: number }
export function sampleBackground(
  previous: CPUHistory | undefined,
  now: CPUSample,
): CPUHistory | undefined {
  if (
    !Number.isSafeInteger(now.pid) ||
    now.pid <= 0 ||
    !Number.isFinite(now.created) ||
    now.created <= 0 ||
    !Number.isFinite(now.at) ||
    !Number.isFinite(now.seconds) ||
    now.seconds < 0
  )
    return
  const fresh = { ...now, busy: 0 }
  if (!previous || previous.pid !== now.pid || previous.created !== now.created) return fresh
  const elapsed = now.at - previous.at
  // Reset after sleep or an interrupted sample. Don't extrapolate a short
  // burst during startup or switching into sustained background work.
  if (elapsed < sampleInterval * 0.9 || elapsed > sampleInterval * 1.5) return fresh
  const used = (now.seconds - previous.seconds) * 1000
  if (used < 0.7 * elapsed) return fresh
  return { ...now, busy: previous.busy + 1 }
}
export function sustainedCPU(sample?: CPUHistory) {
  return !!sample && sample.busy >= 3
}
