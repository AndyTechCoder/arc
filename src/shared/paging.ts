// Translation is expressed in logical points. The Library takes the same
// travel to open on its narrow and wide pages.
export const libraryTravel = 417
export function libraryWidth(spaces: number, manage: boolean) {
  const ideal = manage ? 112 + 24 + spaces * (240 + 24) + 48 + 24 : 417
  return 'min(calc(100vw - 56px), ' + ideal + 'px)'
}
export function bandTravel(points: number) {
  const limit = 215
  return limit * (1 - 1 / ((0.15 * Math.max(0, points)) / limit + 1))
}
export function pageProgress(points: number, width: number) {
  if (points < 0) return -bandTravel(-points) / width
  if (points > width) return 1 + bandTravel(points - width) / width
  return points / width
}

// A deliberate flick can finish a partial swipe. A few points of noisy
// diagonal travel should settle at the original page.
export function settleTarget(progress: number, velocity: number) {
  if (velocity < -0.8 && progress < 0.96) return 0
  if (velocity > 0.8 && progress >= 0.045) return 1
  return progress >= 0.5 ? 1 : 0
}

// Critically damped response, x(t)=(A+Bt)e^(-ωt), measured at ω≈30.6/s.
// Bound the initial velocity so a fast release cannot overshoot the page.
export function settledProgress(from: number, to: number, speed: number, elapsedMs: number) {
  if (elapsedMs >= 290 || from === to) return to
  const omega = 30.6
  const t = Math.max(0, elapsedMs) * 0.001
  const distance = from - to
  const bound = Math.abs(distance) * omega
  const v = Math.sign(to - from) * Math.max(0, Math.min(bound, Math.sign(to - from) * speed))
  return to + (distance + (v + omega * distance) * t) * Math.exp(-omega * t)
}
export function recedingSidebar(fraction: number) {
  const p = Math.max(0, Math.min(1, fraction))
  return { opacity: Math.min(1, Math.max(0, 1 - 1.9 * (p - 0.05))), scale: 1 - 0.1 * p }
}
