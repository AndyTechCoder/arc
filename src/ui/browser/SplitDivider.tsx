import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react'
import { balanceDivider, slideDivider, samePaneLayout, normalise } from '../../shared/splitLayout'
import type { Tab } from '../../shared/types'
import { pulse } from '../common/haptics'
import { current, get, organize, subscribe } from '../store'

export type PaneSizing = { tab: Tab; weights: number[] }

function resize(tab: Tab, weights: number[]) {
  if (weights.every((v, i) => Math.abs(v - tab.weights[i]) < 1e-8)) return
  organize('Resize Split View', (s) => {
    const active = current(s).tab
    if (active && samePaneLayout(tab, active)) active.weights = weights
  })
}

// One balance at a time in this window. A divider grabbed mid-flight
// must start at the visible boundary, even though its target is already
// the single committed resize in Undo.
let balancing: { area: HTMLElement; cancel: () => void } | undefined
function paneFrames(area: HTMLElement, tab: Tab) {
  const frames = Array.from(area.querySelectorAll<HTMLElement>(':scope > .page-frame.visible.split'))
  return tab.pages.map(({ id }) => frames.find((el) => el.dataset.page === id))
}

type Props = {
  tab: Tab
  index: number
  lengths: number[]
  style: CSSProperties
  preview: (sizing?: PaneSizing) => void
}

export function SplitDivider({ tab, index, lengths, style, preview }: Props) {
  const vertical = tab.axis === 'vertical'
  function balance(e: { currentTarget: HTMLDivElement }) {
    const parent = e.currentTarget.parentElement!
    const length = vertical ? parent.clientHeight : parent.clientWidth
    const weights = balanceDivider(tab.weights, tab.axis, length, index, devicePixelRatio)
    if (weights === tab.weights) return
    balancing?.cancel()
    if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return resize(tab, weights)
    const frames = paneFrames(parent, tab)
    const before = frames[index - 1],
      after = frames[index]
    if (!before || !after) return resize(tab, weights)
    const size = vertical ? 'height' : 'width'
    const position = vertical ? 'top' : 'left'
    const divider = e.currentTarget
    const origins: [HTMLElement, Keyframe][] = [
      [before, { [size]: getComputedStyle(before)[size] }],
      [divider, { [position]: getComputedStyle(divider)[position] }],
      [after, { [position]: getComputedStyle(after)[position], [size]: getComputedStyle(after)[size] }],
    ]
    resize(tab, weights)
    const target = current().tab
    if (!target || !samePaneLayout({ ...tab, weights }, target)) return
    // Arc's 84 pt move reached 26, 44, 60, 73 and 81.5 pt at 30 fps.
    // Interpolate actual bounds so that text and page content reflow.
    const animations = origins.map(([node, from]) =>
      node.animate([from, {}], {
        id: 'split-balance',
        duration: 200,
        easing: 'cubic-bezier(0,.082,.554,1)',
      }),
    )
    function cancel() {
      if (balancing?.cancel !== cancel) return
      balancing = undefined
      off()
      window.removeEventListener('resize', cancel)
      for (const animation of animations) animation.cancel()
    }
    const off = subscribe(() => {
      const s = get()
      if (
        s.drag ||
        s.mediaFullscreen ||
        s.library ||
        s.panel ||
        !s.data.settings.animations ||
        !samePaneLayout(target, current(s).tab)
      )
        cancel()
    })
    balancing = { area: parent, cancel }
    window.addEventListener('resize', cancel)
    void Promise.allSettled(animations.map((animation) => animation.finished)).then(cancel)
  }

  function begin(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    const own = e.currentTarget
    const parent = own.parentElement!
    if (parent.classList.contains('resizing')) return
    const pointer = e.pointerId
    const bounds = parent.getBoundingClientRect()
    const start = vertical ? e.clientY : e.clientX
    const length = vertical ? bounds.height : bounds.width
    let snapped = false
    let displaced = false
    let initial = tab.weights
    if (balancing?.area === parent) {
      const sizes = paneFrames(parent, tab).map((pane) => {
        const rect = pane?.getBoundingClientRect()
        return (vertical ? rect?.height : rect?.width) ?? 0
      })
      balancing.cancel()
      if (sizes.every((value) => value > 0)) {
        initial = normalise(sizes)
        preview({ tab, weights: initial })
      }
    }
    let weights = initial
    const guard = new AbortController()
    const events = { signal: guard.signal }
    const stop = subscribe(() => {
      const s = get()
      if (
        s.drag ||
        s.panel ||
        s.peek ||
        s.mediaFullscreen ||
        s.sheet ||
        s.library ||
        !samePaneLayout(tab, current(s).tab)
      )
        end()
    })
    own.setPointerCapture(pointer)
    parent.classList.add('resizing')
    // Changing the stacking order of native pages can release capture
    // and generate a stationary hover, even mid-press. Track real motion
    // to window-level pointerup. A new press abandons a lost gesture.
    function move(ev: globalThis.PointerEvent) {
      if (ev.pointerId !== pointer || (ev.type === 'pointermove' && !(ev.buttons & 1))) return
      const next = vertical ? ev.clientY : ev.clientX
      const delta = next - start
      if (Math.abs(delta) >= 6) displaced = true
      const result = slideDivider(initial, tab.axis, length, index, delta, displaced, devicePixelRatio)
      if (result.snapped && !snapped) pulse('snap')
      snapped = result.snapped
      weights = result.weights
      preview({ tab, weights })
    }
    function end(ev?: globalThis.PointerEvent) {
      if (guard.signal.aborted || (ev && ev.pointerId !== pointer)) return
      guard.abort()
      stop()
      if (own.hasPointerCapture(pointer)) own.releasePointerCapture(pointer)
      parent.classList.remove('resizing')
      // The final pointer can be newer than the last animation frame.
      if (ev?.type === 'pointerup') {
        move(ev)
        resize(tab, weights)
      }
      preview()
    }
    window.addEventListener('pointermove', move, events)
    window.addEventListener('pointerup', end, events)
    window.addEventListener('pointercancel', end, events)
    window.addEventListener('pointerdown', () => end(), { ...events, capture: true })
    window.addEventListener('blur', () => end(), events)
    window.addEventListener('resize', () => end(), events)
    window.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key !== 'Escape') return
        ev.preventDefault()
        ev.stopImmediatePropagation()
        end()
      },
      { ...events, capture: true },
    )
  }

  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const back = vertical ? 'ArrowUp' : 'ArrowLeft'
    const forward = vertical ? 'ArrowDown' : 'ArrowRight'
    if (!['Home', 'End', 'Enter', back, forward].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Enter') return balance(e)
    balancing?.cancel()
    const parent = e.currentTarget.parentElement!
    const length = vertical ? parent.clientHeight : parent.clientWidth
    const delta =
      e.key === 'Home'
        ? -length
        : e.key === 'End'
          ? length
          : (e.key === back ? -1 : 1) * (e.shiftKey ? 40 : 8)
    resize(
      tab,
      slideDivider(tab.weights, tab.axis, length, index, delta, false, devicePixelRatio).weights,
    )
  }
  const adjacent = lengths[index - 1] + lengths[index]
  const percentage = adjacent ? Math.round((lengths[index - 1] / adjacent) * 100) : 50
  return (
    <div
      className={'split-divider ' + (vertical ? 'vertical' : 'horizontal')}
      role="separator"
      aria-label="Resize Split View"
      aria-orientation={vertical ? 'horizontal' : 'vertical'}
      aria-valuenow={percentage}
      aria-valuetext={percentage + '% ' + (vertical ? 'above' : 'on the left')}
      tabIndex={0}
      style={style}
      onPointerDown={begin}
      onDoubleClick={balance}
      onKeyDown={key}
    >
      <i />
    </div>
  )
}
