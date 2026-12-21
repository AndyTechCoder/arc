// Escape ends the drag while the button may still be down. Chromium can
// dispatch a click on the original row much later, when the user releases.
// Match that press only. A new press or a keyboard activation is independent.
export function suppressDragClick(pointerId: number) {
  const guard = new AbortController()
  const capture = { capture: true, signal: guard.signal }
  window.addEventListener('pointerdown', () => guard.abort(), capture)
  window.addEventListener('pointercancel', () => guard.abort(), capture)
  window.addEventListener(
    'click',
    (event) => {
      if (!event.detail || (event instanceof PointerEvent && event.pointerId !== pointerId)) return
      guard.abort()
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    capture,
  )
}
