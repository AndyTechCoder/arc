import { useLayoutEffect, useRef, type RefObject } from 'react'

// Ask Blink for the actual text-control caret. A mirror span or measured
// substring drifts away from ligatures, scrolled text and platform fonts.
// The usual case (typing at the end) needs a single hit test.
function insertionX(field: HTMLInputElement) {
  const offset = field.selectionStart
  if (offset === null || offset !== field.selectionEnd) return
  const box = field.getBoundingClientRect()
  if (box.width < 3 || !box.height) return
  let lo = box.left + 0.5
  // Hit just inside the clipped line. The last half point can span
  // two offsets for narrow no-break spaces at a rounded scroll offset.
  const end = box.right - 1 / 16
  let hi = end
  let x = offset === field.value.length && offset > 0 ? hi : lo
  for (let i = 0; i < 13 && lo <= hi; i++) {
    const hit = document.caretPositionFromPoint(x, box.top + box.height / 2)
    if (!hit || hit.offsetNode !== field) return
    if (hit.offset === offset) {
      const rect = hit.getClientRect()
      if (!rect || !rect.height) return
      // The text control rounds scrollLeft, so the final insertion point
      // can be a fraction beyond its right edge. Keep the same hit-tested
      // position and let the stroke overhang into the field's gutter. An
      // inset of even 1.5 pt can select the previous character for a space.
      const parent = field.offsetParent
      if (!parent || rect.x < box.left - 1 || rect.x > box.right + 1) return
      const scale = box.width / parseFloat(getComputedStyle(field).width)
      const origin = parent.getBoundingClientRect().left + parent.clientLeft * scale
      const anchor = Math.max(box.left + 0.5, Math.min(end, rect.x + 0.5 * scale))
      return (anchor - origin) / scale
    }
    if (hit.offset < offset) lo = x + 0.25
    else hi = x - 0.25
    x = (lo + hi) / 2
  }
  return undefined
}

export function useInsertionPoint(
  input: RefObject<HTMLInputElement | null>,
  value: string,
  scope: string,
) {
  const indicator = useRef<HTMLSpanElement>(null)
  const refresh = useRef<() => void>(undefined)
  useLayoutEffect(() => {
    const field = input.current
    const point = indicator.current
    if (!field || !point || !document.caretPositionFromPoint) return
    let composing = false
    let frame = 0
    const collapsed = () =>
      !composing &&
      document.hasFocus() &&
      document.activeElement === field &&
      field.selectionStart === field.selectionEnd
    const draw = () => {
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      const offset = collapsed() ? insertionX(field) : undefined
      if (offset === undefined) {
        point.hidden = true
        return
      }
      // Blink has already laid out the line for insertionX. Fetching
      // animations after moving the marker would force a second layout.
      // Showing a hidden marker starts its CSS animation at zero.
      if (!point.hidden) {
        for (const animation of point.getAnimations()) animation.currentTime = 0
      }
      point.style.left = offset + 'px'
      point.hidden = false
    }
    // The edit, its selection and the text control's scroll adjustment can
    // all report a different caret in the same frame. Hit test the final
    // position before paint. Give IME and selection their native caret
    // immediately, even when the window is losing focus.
    const refreshPoint = () => {
      if (!collapsed()) {
        if (frame) cancelAnimationFrame(frame)
        frame = 0
        point.hidden = true
      } else if (!frame) frame = requestAnimationFrame(draw)
    }
    refresh.current = refreshPoint
    const controller = new AbortController()
    const options = { signal: controller.signal }
    field.addEventListener(
      'compositionstart',
      () => {
        composing = true
        refreshPoint()
      },
      options,
    )
    field.addEventListener(
      'compositionend',
      () => {
        composing = false
        refreshPoint()
      },
      options,
    )
    for (const event of ['focus', 'blur', 'scroll', 'selectionchange'])
      field.addEventListener(event, refreshPoint, options)
    window.addEventListener('focus', refreshPoint, options)
    window.addEventListener('blur', refreshPoint, options)
    const observer = new ResizeObserver(draw)
    observer.observe(field)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      controller.abort()
      observer.disconnect()
      refresh.current = undefined
    }
  }, [input])
  useLayoutEffect(() => refresh.current?.(), [value, scope])
  return indicator
}
