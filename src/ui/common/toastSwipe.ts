// In content coordinates a swipe toward the upper-right moves the
// scroll position left or down. Pointer drags use screen coordinates.
function outward(right: number, up: number) {
  return Math.max(right, up) >= 16 && right + up > 0
}

export function toastSwipe(el: HTMLElement, dismiss: () => void) {
  let start: { pointer: number; x: number; y: number } | undefined
  let right = 0,
    up = 0,
    last = -Infinity
  let momentum = false
  let sent = false
  function leave() {
    if (sent) return
    sent = true
    start = undefined
    dismiss()
  }
  function scroll(e: WheelEvent) {
    if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey || e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL)
      return
    e.preventDefault()
    e.stopPropagation()
    if (sent || momentum) return
    if (e.timeStamp - last > 180) right = up = 0
    last = e.timeStamp
    right -= e.deltaX
    up += e.deltaY
    if (outward(right, up)) leave()
  }
  const off = window.arc.on('scrollPhase', (phase) => {
    momentum = phase === 'momentum'
    if (phase !== 'begin' || performance.now() - last > 80) right = up = 0
  })
  function press(e: PointerEvent) {
    if (e.isTrusted && e.button === 0 && e.isPrimary)
      start = { pointer: e.pointerId, x: e.clientX, y: e.clientY }
  }
  function end() {
    start = undefined
  }
  function move(e: PointerEvent) {
    if (!start || !e.isTrusted || start.pointer !== e.pointerId) return
    if (!(e.buttons & 1)) return end()
    if (outward(e.clientX - start.x, start.y - e.clientY)) {
      // Retarget the release away from a share or undo button.
      if (el.isConnected && e.buttons & 1) el.setPointerCapture(e.pointerId)
      leave()
    }
  }
  function click(e: MouseEvent) {
    if (sent) {
      e.stopPropagation()
      e.preventDefault()
    }
  }
  el.addEventListener('wheel', scroll, { passive: false })
  el.addEventListener('pointerdown', press)
  el.addEventListener('click', click, true)
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
  window.addEventListener('blur', end)
  return () => {
    off()
    el.removeEventListener('wheel', scroll)
    el.removeEventListener('pointerdown', press)
    el.removeEventListener('click', click, true)
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', end, true)
    window.removeEventListener('pointercancel', end, true)
    window.removeEventListener('blur', end)
  }
}
