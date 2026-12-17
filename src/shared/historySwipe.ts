import type { Events } from './bridge'

type Phase = Events['scrollPhase']
type Phases = (notify: (phase: Phase) => void) => () => void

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
  let blocked = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let href = ''
  let touching = false
  let momentum = false
  function cancel() {
    if (!touching && !momentum) clearTimeout(timer)
    if (distance) report(0, true)
    distance = 0
    blocked = true
  }
  function finish() {
    clearTimeout(timer)
    if (!available() || href !== location.href) return cancel()
    if (distance) report(distance, true)
    blocked = true
    distance = 0
  }
  function reset() {
    touching = momentum = false
    cancel()
    last = -Infinity
  }
  // A phase may reach this renderer a frame after the first wheel delta.
  // Retain that delta. A missing release should never navigate a page.
  const off = phases((phase) => {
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
      if (distance) cancel()
      blocked = false
    }
    last = e.timeStamp
    if (blocked) return
    if (!canSwipe(e) || !available()) return cancel()
    if (!distance) {
      if (!e.deltaX || Math.abs(e.deltaY) * 1.5 > Math.abs(e.deltaX) || handlesScroll(e)) return cancel()
      href = location.href
    } else if (href !== location.href || Math.abs(e.deltaY) > Math.abs(distance) + 8) return cancel()
    distance += e.deltaX
    report(distance, false)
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
