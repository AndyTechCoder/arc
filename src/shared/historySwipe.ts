import type { Events } from './bridge'

export type HistoryPhase = Events['scrollPhase'] | Events['historyTravel']
type Phases = (notify: (phase: HistoryPhase) => void) => () => void

// Chromium reports continuous horizontal trackpad movement in CSS pixels.
// Keep the entire gesture with its initial target (including momentum).
export const historyDistance = 64
type Scroll = Pick<
  WheelEvent,
  | 'deltaX'
  | 'deltaY'
  | 'deltaMode'
  | 'shiftKey'
  | 'metaKey'
  | 'ctrlKey'
  | 'altKey'
  | 'isTrusted'
  | 'defaultPrevented'
  | 'timeStamp'
>

export function watchHistorySwipe(
  target: Window | HTMLElement,
  available: () => boolean,
  report: (distance: number, released: boolean) => void,
  phases: Phases,
) {
  let last = -Infinity
  let distance = 0
  let wheel = 0
  let direction = 0
  let travel: number | undefined
  let blocked = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let href = ''
  let touching = false
  let momentum = false
  function present() {
    // The first trusted wheel chooses the page and direction. Physical
    // travel can refine its progress but can never start a gesture, change
    // panes or turn a retreat through zero into the opposite navigation.
    const delta = travel === undefined ? wheel : travel * historyDistance
    distance = direction * delta > 0 ? delta : 0
    report(distance, false)
  }
  function stop() {
    direction = wheel = distance = 0
    travel = undefined
    blocked = true
  }
  function cancel() {
    if (!touching && !momentum) clearTimeout(timer)
    if (distance) report(0, true)
    stop()
  }
  function finish() {
    clearTimeout(timer)
    if (!available() || href !== location.href) return cancel()
    if (distance) report(distance, true)
    stop()
  }
  function reset() {
    touching = momentum = false
    cancel()
    last = -Infinity
  }
  // A phase may reach this renderer a frame after the first wheel delta.
  // Retain that delta. A missing release should never navigate a page.
  const off = phases((phase) => {
    if (typeof phase !== 'string') {
      if (!touching || momentum || blocked) return
      if (phase === null || !Number.isFinite(phase) || Math.abs(phase) > 1) return cancel()
      travel = phase
      if (direction) {
        if (!available() || href !== location.href) return cancel()
        present()
      }
      return
    }
    clearTimeout(timer)
    if (phase === 'begin') {
      if (touching) cancel()
      touching = true
      blocked = momentum = false
    } else if (phase === 'cancel' || phase === 'stop') {
      cancel()
      touching = momentum = false
    } else {
      if (touching || distance) finish()
      touching = false
      blocked = true
      momentum = phase === 'momentum'
    }
    if (touching || momentum) timer = setTimeout(reset, 10_000)
  })
  function scroll(event: Event) {
    const e = event as WheelEvent
    if (!e.isTrusted) return
    if (momentum) {
      last = e.timeStamp
      return
    }
    if (!touching && e.timeStamp - last > 180) {
      if (direction) cancel()
      blocked = false
    }
    last = e.timeStamp
    if (blocked) return
    if (!canSwipe(e) || !available()) return cancel()
    if (!direction) {
      if (!e.deltaX || Math.abs(e.deltaY) * 1.5 > Math.abs(e.deltaX) || handlesScroll(e)) return cancel()
      href = location.href
      direction = Math.sign(e.deltaX)
    } else if (href !== location.href || Math.abs(e.deltaY) > Math.abs(wheel) + 8) return cancel()
    wheel += e.deltaX
    present()
    clearTimeout(timer)
    timer = touching ? setTimeout(reset, 10_000) : setTimeout(finish, 86)
  }
  target.addEventListener('wheel', scroll, { passive: true })
  target.addEventListener('pointerdown', cancel, true)
  window.addEventListener('pagehide', reset)
  window.addEventListener('blur', reset)
  window.addEventListener('keydown', cancel, true)
  return () => {
    off()
    reset()
    target.removeEventListener('wheel', scroll)
    target.removeEventListener('pointerdown', cancel, true)
    window.removeEventListener('pagehide', reset)
    window.removeEventListener('blur', reset)
    window.removeEventListener('keydown', cancel, true)
  }
}

export function canSwipe(e: Scroll) {
  return (
    e.isTrusted &&
    e.deltaMode === 0 &&
    !e.defaultPrevented &&
    !e.shiftKey &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey
  )
}

function handlesScroll(event: WheelEvent) {
  for (const el of event.composedPath()) {
    if (!(el instanceof Element)) continue
    const style = getComputedStyle(el)
    if (style.overscrollBehaviorX !== 'auto') return true
    if (el.scrollWidth <= el.clientWidth + 1) continue
    if (el === document.scrollingElement || ['scroll', 'auto', 'overlay'].includes(style.overflowX))
      return true
  }
  return false
}
