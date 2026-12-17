// Arc only takes hold when the first movement is toward the right. The
// distance remains signed after that, including a reversal past the start.
export class PeekSwipe {
  private direction: 'new' | 'blocked' | 'held' = 'new'
  private amount = 0
  get held() {
    return this.direction === 'held'
  }
  get distance() {
    return this.amount
  }
  get closes() {
    return this.held && this.amount >= 60
  }
  move(deltaX: number, deltaY: number) {
    if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return false
    if (this.direction === 'new') {
      if (!deltaX && !deltaY) return false
      this.direction = deltaX < 0 && Math.abs(deltaY) < -deltaX ? 'held' : 'blocked'
    }
    if (!this.held) return false
    this.amount -= deltaX
    return true
  }
}

// A fit to the 1128 and 1232 pt cards. Their centers travel by about
// 10 points per percent of scale. The controls drift in the other direction.
// The recordings give the motion, but not the physical finger distance.
export function peekTransform(distance: number, width: number, height: number) {
  const d = (0.00045 * distance) / (1 + Math.abs(distance) / 300)
  const scale = 1 - d
  const x = (Math.min(width * 1.1, 1000) + width / 2) * d
  const y = (height / 2) * d
  const controls = -Math.min(862, width * 0.9) * d
  const transform = (x: number, y: number) =>
    'translate3d(' + x + 'px,' + y + 'px,0) scale(' + scale + ')'
  return { x, y, controls, scale, card: transform(x, y), column: transform(controls, y - 7 * d) }
}
