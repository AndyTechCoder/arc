export interface EdgePoint {
  x: number
  y: number
}
export interface EdgeWindow {
  width: number
  height: number
  sidebarWidth: number
  fullscreen?: boolean
}

// A motion coming from elsewhere on the desktop must not open a window's
// sidebar. Once armed from inside, keep following it a little way past
// the edge, including the bottom corner of the window.
export function edgeRegion(
  { x, y }: EdgePoint,
  { width, height, sidebarWidth, fullscreen }: EdgeWindow,
) {
  const beside = y >= 32 && y < height + 17
  if (x >= -3 && (fullscreen ? x <= 5 : x < 5) && beside && y < height) return 'strip'
  if (x < 0) return x >= 8 - sidebarWidth && beside ? 'outside' : 'away'
  if (x >= width || y < 0 || y >= height) return 'away'
  return x <= sidebarWidth + 81 ? 'near' : 'inside'
}

export class EdgeDwell {
  private armed = false
  private start?: number
  private deadline?: number
  private last?: EdgePoint
  reset() {
    this.armed = false
    this.start = this.deadline = this.last = undefined
  }
  sample(point: EdgePoint, window: EdgeWindow, now: number, open: boolean) {
    const region = edgeRegion(point, window)
    const motion = point.x !== this.last?.x || point.y !== this.last?.y
    this.last = point
    if (region !== 'outside') this.armed = region !== 'away'
    const eligible = region === 'strip' || (region === 'outside' && this.armed)
    if (open || !eligible) {
      this.start = this.deadline = undefined
      return open && (region === 'inside' || region === 'away') ? 'hide' : undefined
    }
    if (this.start === undefined || this.deadline === undefined) {
      this.start = now
      // Full screen picks up the pointer sooner. Motion inside the strip
      // does not restart this timer, even on a half-point approach.
      this.deadline = now + (window.fullscreen && region === 'strip' ? 100 : 130)
    } else if (motion && region === 'outside') {
      this.deadline = Math.min(now, this.start + 75) + 130
    }
    if (now < this.deadline) return this.deadline - now
    this.start = this.deadline = undefined
    return 'show'
  }
}

// Fit of Arc's 120 Hz reveal. Limit overshoot on extra-wide sidebars so
// no part of the web page flashes through the gap on the left.
export function revealProgress(ms: number, width: number) {
  const t = Math.max(ms, 0) * 0.001
  const frequency = Math.sqrt(1134 - 27 * 27)
  const progress =
    1 -
    Math.exp(-27 * t) * (Math.cos(t * frequency) + ((27 - 9.1) / frequency) * Math.sin(t * frequency))
  return Math.min(1 + 4 / (width + 5.5), progress)
}
export function edgeSpring(width: number) {
  const stops = Array.from({ length: 33 }, (_, i) =>
    i === 32 ? '1' : revealProgress(i * 8, width).toFixed(5),
  )
  return 'linear(' + stops.join(',') + ')'
}
