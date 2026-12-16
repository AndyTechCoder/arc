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
) {
  let last = -Infinity
  let distance = 0
  let blocked = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let href = ''
  function cancel() {
    clearTimeout(timer)
    if (distance) report(0, true)
    distance = 0
    blocked = true
  }
  function finish() {
    if (!available() || href !== location.href) return cancel()
    if (distance) report(distance, true)
    blocked = true
    distance = 0
  }
  function scroll(event: Event) {
    const e = event as WheelEvent
    if (!e.isTrusted) return
    if (e.timeStamp - last > 180) {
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
    timer = setTimeout(finish, 86)
  }
  target.addEventListener('wheel', scroll, { passive: true })
  target.addEventListener('pointerdown', cancel, true)
  window.addEventListener('pagehide', cancel)
  window.addEventListener('blur', cancel)
  return () => {
    clearTimeout(timer)
    target.removeEventListener('wheel', scroll)
    target.removeEventListener('pointerdown', cancel, true)
    window.removeEventListener('pagehide', cancel)
    window.removeEventListener('blur', cancel)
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
