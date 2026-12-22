import type { Theme } from '../../shared/types'
import { cloneTheme } from '../../shared/themes'
import { clamp } from '../../shared/colors'

type Slider = 'grain' | 'intensity'

// Preview changes belong to the editor until it closes. Group each
// drag or run of wheel deltas into a single step and leave navigation
// through the swatch pages out of that history.
export class ThemeEdits {
  private past: Theme[] = []
  private future: Theme[] = []
  private dragging = false
  private moved = false
  private wheel?: { control: Slider; time: number }

  start() {
    this.dragging = true
    this.moved = false
    this.wheel = undefined
  }
  end() {
    this.dragging = false
    this.moved = false
  }

  record(current: Theme, next: Theme, control?: Slider, time = performance.now()) {
    if (JSON.stringify(current) === JSON.stringify(next)) return false
    const rolling = control && this.wheel?.control === control && time - this.wheel.time < 300
    if (!this.moved && !rolling) {
      this.past.push(cloneTheme(current))
      if (this.past.length > 60) this.past.shift()
    }
    this.future.length = 0
    this.wheel = control ? { control, time } : undefined
    this.moved = this.dragging
    return true
  }

  restore(current: Theme, redo = false) {
    this.wheel = undefined
    this.end()
    const previous = (redo ? this.future : this.past).pop()
    if (previous) (redo ? this.past : this.future).push(cloneTheme(current))
    return previous
  }
}

// The dial stops at twelve o'clock in either direction. A small motion
// across that seam shouldn't flip zero grain into the maximum and back.
export function dialValue(x: number, y: number, previous: number, drag: boolean) {
  if (Math.hypot(x, y) < 7) return previous
  const next = (1 + Math.atan2(x, -y) / (Math.PI * 2)) % 1
  if (drag && Math.abs(next - previous) > 0.75) return previous < 0.5 ? 0 : 1
  return next
}

export function wheelAdjustment(value: number, x: number, y: number, mode: number) {
  const delta = Math.abs(x) > Math.abs(y) ? x : -y
  const step = mode === 1 ? delta / 60 : mode === 2 ? delta : delta / 600
  return clamp(value + clamp(step, -0.05, 0.05))
}

// Treat landing on a mark as a crossing. Leaving the same mark should
// not fire twice, including at the stops and after a keyboard nudge.
export function crossesMark(control: Slider, from: number, to: number) {
  const divisions = control === 'intensity' ? 10 : 5
  const mark = (x: number) => Math.round(x * divisions * 1e8) / 1e8
  if (to > from) return Math.floor(mark(to)) > Math.floor(mark(from))
  return Math.ceil(mark(to)) < Math.ceil(mark(from))
}
