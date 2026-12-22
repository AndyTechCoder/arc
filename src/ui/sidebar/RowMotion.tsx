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
interface Proposal {
  target: string
  offset: number
  images: HTMLElement[]
}
type Snapshot = Map<string, Frame> & { proposal?: Proposal }
const keyFor = (row: HTMLElement) =>
  row.dataset.item ||
  (row.dataset.first
    ? 'heading:' + row.dataset.first
    : row.classList.contains('rule')
      ? 'divider'
      : 'new')
const selector = '.side-row[data-item],.today-group,.rule,.side-row.new-tab'
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

// At release Arc removes the floating copy immediately and holds the two
// stationary rows through the next 13 frames at 60 Hz. Keep only their
// presentation. The documents, undo history and hit targets change at once.
const releaseDuration = (13 * 1000) / 60
function captureProposal(
  content: HTMLElement,
  viewport: DOMRect,
  origin: DOMRect,
): Proposal | undefined {
  const target = content.querySelector<HTMLElement>(
    '.side-row.tab:is(.drop-left,.drop-right):not(.split-tab)',
  )
  const source = content.querySelector<HTMLElement>('.side-row.tab.drag-source:not(.split-tab)')
  if (!target?.dataset.item || !source) return
  const images = [source, target].map((row) => {
    const rect = row.getBoundingClientRect()
    const image = row.cloneNode(true) as HTMLElement
    for (const node of [image, ...image.querySelectorAll<HTMLElement>('*')]) {
      for (const attr of node.getAttributeNames()) {
        if (
          attr === 'id' ||
          attr === 'role' ||
          attr === 'tabindex' ||
          attr.startsWith('data-') ||
          attr.startsWith('aria-')
        )
          node.removeAttribute(attr)
      }
    }
    Object.assign(image.style, {
      position: 'absolute',
      left: rect.x - viewport.x + 'px',
      top: rect.y - viewport.y + 'px',
      width: rect.width + 'px',
      // The half-row padding is a percentage of the list, which is 16pt
      // narrower than the viewport and narrower still for nested tabs.
      padding: getComputedStyle(row).padding,
      margin: '0',
      animation: 'none',
      transition: 'none',
    })
    return image
  })
  return { target: target.dataset.item, offset: origin.top - viewport.top, images }
}

// React can move a row to a different parent when it becomes a pin. Capture
// the positions of the old nodes before React detaches them, then animate the
// new nodes from the last presented positions. Scroll remains independent.
export class RowMotion extends Component<Props, {}, Snapshot | null> {
  private fades = createRef<HTMLDivElement>()
  private release = createRef<HTMLDivElement>()
  private dismiss?: AbortController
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
    if (active && [...positions.values()].some((frame) => frame.combined === active.id))
      positions.proposal = captureProposal(content, viewport, origin)
    return positions
  }
  private clearRelease() {
    this.dismiss?.abort()
    this.dismiss = undefined
    this.release.current?.replaceChildren()
  }
  private stop() {
    this.clearRelease()
    for (const animation of this.moving) animation.cancel()
    this.moving.clear()
    this.fades.current?.replaceChildren()
  }
  private play(node: HTMLElement, frames: Keyframe[], duration: number, done?: () => void, delay = 0) {
    const animation = node.animate(frames, {
      duration,
      delay,
      fill: 'backwards',
      easing: 'cubic-bezier(.18,.72,.27,1)',
    })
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
    if (this.dismiss) this.stop()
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
    const combined = [...before.values()].find((frame) => frame.combined)?.combined
    const joined = combined && after.get(combined)
    let delay = 0,
      scroll = 0
    if (joined && before.proposal?.target === combined && this.release.current) {
      const layer = this.release.current
      layer.replaceChildren(...before.proposal.images)
      // Removing an earlier row can clamp a scroller to its new maximum.
      // Compare on-screen positions to avoid moving the last item twice.
      scroll = before.proposal.offset - (origin.top - content.parentElement!.getBoundingClientRect().top)
      delay = releaseDuration
      const dismiss = (this.dismiss = new AbortController())
      // focusContent moves focus into a child view on the next frame,
      // which sends blur even while this browser window remains active.
      for (const type of ['pointerdown', 'keydown', 'wheel', 'resize'])
        window.addEventListener(type, () => this.stop(), {
          capture: true,
          passive: true,
          signal: dismiss.signal,
        })
      this.play(joined, [{ opacity: 0 }, { opacity: 0 }], delay, () => {
        if (this.dismiss === dismiss) this.clearRelease()
      })
    }
    const moves: { row: HTMLElement; x: number; y: number }[] = []
    for (const [key, row] of after) {
      const start = before.get(key)!
      const rect = row.getBoundingClientRect()
      const x = start.x + origin.x - rect.x,
        y = start.y + origin.y - rect.y + scroll
      if (Math.abs(x) + Math.abs(y) > 0.5) moves.push({ row, x, y })
    }
    if (combined) {
      // The pane labels and close controls reach full ink in four frames
      // at 60 Hz. Keep the buttons in their final hit regions throughout.
      for (const chip of after.get(combined)?.querySelectorAll<HTMLElement>('.pane-chip') ?? [])
        this.play(chip, [{ opacity: 0.39 }, { opacity: 1 }], 1000 / 15, undefined, delay)
    }
    const tidy = get().tidyToday?.[space.id]?.phase === 'settling'
    const archiving = !tidy && previous.space.today.some((k) => before.get(k)?.label)
    for (const { row, x, y } of moves) {
      this.play(
        row,
        [{ translate: x + 'px ' + y + 'px' }, { translate: '0 0' }],
        tidy ? 225 : 120,
        undefined,
        delay,
      )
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
    return (
      <>
        <div className="leaving-labels" ref={this.fades} aria-hidden inert />
        <div className="released-split" ref={this.release} aria-hidden inert />
      </>
    )
  }
}
