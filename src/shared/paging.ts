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

// Do not carry a flick across a pause or a change in direction. A user
// who pulls a page back under the fingers can change their mind.
export function swipeSpeed(previous: number, delta: number, elapsed: number, width: number) {
  const instant = (delta * 1000) / (Math.max(8, elapsed) * width)
  return previous * instant <= 0 || elapsed >= 82 ? instant : previous * 0.36 + instant * 0.64
}

export function releaseSpeed(speed: number, sinceMotion: number) {
  return speed * Math.min(1, Math.max(0, (90 - sinceMotion) / 70))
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

// The last column and the ring follow the rubber band under the fingers.
export function newSpaceTravel(points: number, width: number) {
  return width * (1 - 1 / (1 + (0.075 * Math.max(0, points)) / width))
}

// Response 0.4 s, damping fraction 0.8. Use the absolute lift time, not
// the number of animation frames, so a missed frame cannot stretch the ring.
export function edgeReturn(elapsedMs: number) {
  const a = (2 * Math.PI * Math.max(0, elapsedMs)) / 400
  return Math.max(0, Math.exp(-0.8 * a) * (Math.cos(0.6 * a) + (4 / 3) * Math.sin(0.6 * a)))
}

export class NewSpacePull {
  private crossed?: number
  shown = 0
  ring = 0
  get full() {
    return this.crossed !== undefined
  }
  ready(now: number) {
    return this.crossed !== undefined && now - this.crossed > 100
  }
  update(travel: number, now: number) {
    const before = this.full
    this.ring = Math.max(0, Math.min(1, travel / 22.5))
    this.shown = Math.max(0, Math.min(1, travel / 15))
    if (this.ring === 1) this.crossed ??= now
    else this.crossed = undefined
    return this.full !== before
  }
}
