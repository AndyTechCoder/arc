// Elapsed time belongs to the page and continues in the background.
// Presentation (the short completion animation) belongs to a window.
export const sweepAfter = 3000
export const sweepPeriod = 1120
export const finishTime = 300
const clamp = (n: number) => Math.min(1, Math.max(0, n))

export type LoadingFrame = { width: number; track: number; head: number; tail: number; opacity: number }
export function loadFrame(ms: number): LoadingFrame {
  const elapsed = Math.max(0, ms)
  if (elapsed < sweepAfter) {
    const t = elapsed % 1600
    const intensity = t <= 700 ? t / 700 : clamp(1 - (t - 700) / 650)
    return { width: 48, track: 0.75 * intensity, head: 0, tail: 0, opacity: 1 }
  }
  const t = elapsed - sweepAfter
  const phase = t % sweepPeriod
  const spread = 1 - (1 - clamp(t / 350)) ** 3
  return {
    width: 48 + 82 * spread,
    track: 0.18,
    head: clamp(phase / 370),
    tail: clamp((phase - 370) / 370),
    opacity: 1,
  }
}
export function finishFrame(last: LoadingFrame, ms: number): LoadingFrame {
  const time = clamp(ms / finishTime)
  const target = Math.min(last.width, 75)
  return {
    width: target + (last.width - target) * (1 - time) ** 2,
    track: 0.76,
    head: 0,
    tail: 0,
    opacity: 1 - time,
  }
}
