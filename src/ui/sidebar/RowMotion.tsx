import { Component, createRef, type RefObject } from 'react'
import type { Space } from '../../shared/types'
import { tabById } from '../../shared/workspace'
import { get } from '../store'

interface Props {
  stack: RefObject<HTMLDivElement | null>
  space: Space
  motion: boolean
}
interface Label {
  x: number
  y: number
  width: number
  height: number
  value: string
  font: string
  spacing: string
  color: string
}
interface Frame {
  x: number
  y: number
  label?: Label
  combined?: string
}
type Snapshot = Map<string, Frame>
const keyFor = (row: HTMLElement) =>
  row.dataset.item ||
  (row.dataset.first
    ? 'heading:' + row.dataset.first
    : row.classList.contains('rule')
      ? 'divider'
      : 'new')
const selector = '.side-row[data-item],.today-group,.rule,.side-row.new-tab'
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

// React can move a row to a different parent when it becomes a pin. Capture
// the positions of the old nodes before React detaches them, then animate the
// new nodes from the last presented positions. Scroll remains independent.
export class RowMotion extends Component<Props, {}, Snapshot | null> {
  private fades = createRef<HTMLDivElement>()
  private moving = new Set<Animation>()
  getSnapshotBeforeUpdate(previous: Props) {
    const { stack, space, motion } = this.props
    const before = previous.space
    const content = stack.current
    if (
      !motion ||
      !content ||
      reduced.matches ||
      before.id !== space.id ||
      (before.today === space.today && before.pinned === space.pinned) ||
      content.closest('[inert]')
    )
      return null
    const viewport = content.parentElement!.getBoundingClientRect()
    const origin = content.getBoundingClientRect()
    const positions: Snapshot = new Map()
    const { data } = get()
    const active = tabById(data, space.activeId)
    for (const row of content.querySelectorAll<HTMLElement>(selector)) {
      const center = row.getBoundingClientRect()
      if (center.bottom < viewport.top - 42 || center.top > viewport.bottom + 42) continue
      const frame: Frame = { x: center.left - origin.left, y: center.top - origin.top }
      const key = keyFor(row)
      if (row.dataset.item && !data.items[key] && row.classList.contains('tab')) {
        // A tab can leave the list without closing. The same document
        // is already represented in the joined row on the first frame.
        const page = row.dataset.rowPage
        if (page && active && active.pages.length > 1 && active.pages.some((p) => p.id === page)) {
          frame.combined = active.id
          positions.set(key, frame)
          continue
        }
        const title = row.querySelector<HTMLElement>('.row-title')
        const value = title?.firstChild?.textContent
        if (title && value) {
          const r = title.getBoundingClientRect(),
            style = getComputedStyle(title)
          frame.label = {
            x: r.left - viewport.left,
            y: r.top - viewport.top,
            width: r.width,
            height: r.height,
            value,
            font: [style.fontWeight, style.fontSize + '/' + style.lineHeight, style.fontFamily].join(
              ' ',
            ),
            spacing: style.letterSpacing,
            color: style.color,
          }
        }
      }
      positions.set(key, frame)
    }
    return positions
  }
  private stop() {
    for (const animation of this.moving) animation.cancel()
    this.moving.clear()
    this.fades.current?.replaceChildren()
  }
  private play(node: HTMLElement, frames: Keyframe[], duration: number, done?: () => void) {
    const animation = node.animate(frames, { duration, easing: 'cubic-bezier(.18,.72,.27,1)' })
    this.moving.add(animation)
    animation.id = 'sidebar-row-motion'
    animation.onfinish = animation.oncancel = () => {
      this.moving.delete(animation)
      done?.()
    }
  }
  componentDidUpdate(previous: Props, _state: {}, before?: Snapshot | null) {
    const { motion, stack, space } = this.props
    if (!motion || reduced.matches || space.id !== previous.space.id) {
      if (this.moving.size) this.stop()
      return
    }
    const content = stack.current
    if (!before || !content) return
    const after = new Map<string, HTMLElement>()
    for (const row of content.querySelectorAll<HTMLElement>(selector)) {
      const key = keyFor(row)
      if (!before.has(key)) continue
      after.set(key, row)
      for (const a of row.getAnimations()) {
        if (a.id === 'sidebar-row-motion' || (a instanceof CSSAnimation && a.animationName === 'arrive'))
          a.cancel()
      }
      for (const a of row.querySelector(':scope > .row-close')?.getAnimations() ?? [])
        if (a.id === 'sidebar-row-motion') a.cancel()
    }
    const origin = content.getBoundingClientRect()
    const moves: { row: HTMLElement; x: number; y: number }[] = []
    for (const [key, row] of after) {
      const start = before.get(key)!
      const rect = row.getBoundingClientRect()
      const x = start.x + origin.x - rect.x,
        y = start.y + origin.y - rect.y
      if (Math.abs(x) + Math.abs(y) > 0.5) moves.push({ row, x, y })
    }
    const combined = [...before.values()].find((frame) => frame.combined)?.combined
    if (combined) {
      // The pane labels and close controls reach full ink in four frames
      // at 60 Hz. Keep the buttons in their final hit regions throughout.
      for (const chip of after.get(combined)?.querySelectorAll<HTMLElement>('.pane-chip') ?? [])
        this.play(chip, [{ opacity: 0.39 }, { opacity: 1 }], 1000 / 15)
    }
    const tidy = get().tidyToday?.[space.id]?.phase === 'settling'
    const archiving = !tidy && previous.space.today.some((k) => before.get(k)?.label)
    for (const { row, x, y } of moves) {
      this.play(row, [{ translate: x + 'px ' + y + 'px' }, { translate: '0 0' }], tidy ? 225 : 120)
      // A tap can land during the very first presentation frame of a close.
      // Put each Today × at its final position straight away, while letting
      // the rest of the row follow its regular 120 ms slide.
      if (archiving && !x && y > 0 && row.closest('.today')) {
        const close = row.querySelector<HTMLElement>(':scope > button.row-close')
        if (close) this.play(close, [{ translate: '0 ' + -y + 'px' }, { translate: '0 0' }], 120)
      }
    }
    // Leave just the outgoing title, without a hit target or a second tab
    // in the accessibility tree. Repeated clicks already reach the next ×.
    for (const { label } of before.values()) {
      if (!label || !this.fades.current) continue
      const el = document.createElement('span')
      el.dataset.label = label.value
      Object.assign(el.style, {
        top: label.y + 'px',
        left: label.x + 'px',
        width: label.width + 'px',
        height: label.height + 'px',
        font: label.font,
        letterSpacing: label.spacing,
        color: label.color,
      })
      this.fades.current.append(el)
      this.play(el, [{ opacity: 1 }, { opacity: 0 }], 220, () => el.remove())
    }
  }
  componentWillUnmount() {
    this.stop()
  }
  render() {
    return <div className="leaving-labels" ref={this.fades} aria-hidden inert />
  }
}
