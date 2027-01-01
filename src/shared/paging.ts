// Translation is expressed in logical points. The Library takes the same
// travel to open on its narrow and wide pages.
export const libraryTravel = 417
export const trackpadTravel = 836

// The pull beyond a fully open Library is measured in points of movement,
// independent of whether the narrow list or a wide strip of Spaces is visible.
export function libraryProgress(travel: number, fullTravel: number, opening: boolean, width: number) {
  const extra = opening ? travel - fullTravel : -travel
  if (extra <= 0) return pageProgress(travel, fullTravel)
  const points = (extra * trackpadTravel) / fullTravel
  const offset = 185 * (1 - 1 / (1 + (0.08 * points) / 185))
  return opening ? 1 + offset / width : -offset / width
}

export function libraryRelease(progress: number, speed: number, width: number) {
  // A short flick commits the lists. A wide strip of Space cards still
  // needs to cross halfway, even at a high release velocity.
  if (width <= libraryTravel) {
    if (speed > 0.2 && progress >= 0.03) return 1
    if (speed < -0.2 && progress <= 0.97) return 0
  }
  return progress > 0.5 ? 1 : 0
}
const spaceCardPitch = 240 + 24
export function spaceCardRange(scroll: number, width: number, count: number) {
  // Overhanging shadows, an adjacent drop target and a card sliding into
  // a vacated slot all need their contents before they reach the edge.
  const pad = 2
  const start = Math.max(0, Math.floor((scroll - 24) / spaceCardPitch) - pad)
  const end = Math.min(count, Math.ceil((scroll + width) / spaceCardPitch) + pad)
  return { start, end }
}
export function spaceCardsWidth(spaces: number) {
  // The first card starts at x=139. Every card adds 264 points, with
  // room after the last for the New Space control and its outer inset.
  return 139 + spaces * spaceCardPitch + 48 + 29.5
}

export function libraryWidth(spaces: number, manage: boolean) {
  const ideal = manage ? spaceCardsWidth(spaces) : 417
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
export function recedingSidebar(fraction: number, button = false) {
  const p = Math.max(0, Math.min(1, fraction))
  const opacity = button ? 1 - 2 * p : p <= 0.35 ? 1 - 1.9 * (p - 0.05) : (0.43 * (0.5 - p)) / 0.15
  return { opacity: Math.min(1, Math.max(0, opacity)), scale: 1 - 0.1 * p }
}

// The last column and the ring follow the rubber band under the fingers.
export function newSpaceTravel(points: number, width: number) {
  return width * (1 - 1 / (1 + (0.075 * Math.max(0, points)) / width))
}

// Resume from the current presentation of a rebounding column. Input
// distance is nonlinear, so reusing the display offset would jump inward.
export function newSpaceInput(offset: number, width: number) {
  if (offset <= 0 || width <= 0) return 0
  return (offset * width) / (0.075 * Math.max(width - offset, 0.001))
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

// Non-precise mouse wheels deliver signed lines, without a finger-up
// boundary. A reversal subtracts from the same sum. Ignore all samples
// during the cooldown, including their timestamps.
export class SidebarWheel {
  private last = -Infinity
  private fired = -Infinity
  private distance = 0
  add(lines: number, now: number) {
    if (!Number.isFinite(lines) || !Number.isFinite(now) || now - this.fired < 250) return 0
    if (now - this.last > 50) this.distance = 0
    this.last = now
    this.distance += lines
    if (Math.abs(this.distance) <= 1) return 0
    const direction = Math.sign(this.distance)
    this.distance = 0
    this.fired = now
    return direction
  }
}
