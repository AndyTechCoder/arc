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
  let hi = box.right - 0.5
  let x = offset === field.value.length && offset > 0 ? hi : lo
  for (let i = 0; i < 13 && lo <= hi; i++) {
    const hit = document.caretPositionFromPoint(x, box.top + box.height / 2)
    if (!hit || hit.offsetNode !== field) return
    if (hit.offset === offset) {
      const rect = hit.getClientRect()
      if (!rect || !rect.height) return
      // Undo the scope animation's scale. Horizontal scrolling is rounded
      // to pixels, but the last glyph can still end a fraction past the edge.
      const left = ((rect.x - box.left) * field.offsetWidth) / box.width
      if (left < -1 || left > field.offsetWidth + 1) return
      return field.offsetLeft + Math.max(0.5, Math.min(field.offsetWidth - 1.5, left))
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
    const draw = () => {
      const offset =
        !composing && document.hasFocus() && document.activeElement === field
          ? insertionX(field)
          : undefined
      if (offset === undefined) {
        point.hidden = true
        return
      }
      point.style.left = offset + 'px'
      point.hidden = false
      for (const animation of point.getAnimations()) animation.currentTime = 0
    }
    refresh.current = draw
    const controller = new AbortController()
    const options = { signal: controller.signal }
    field.addEventListener(
      'compositionstart',
      () => {
        composing = true
        draw()
      },
      options,
    )
    field.addEventListener(
      'compositionend',
      () => {
        composing = false
        draw()
      },
      options,
    )
    for (const event of ['focus', 'blur', 'scroll', 'selectionchange'])
      field.addEventListener(event, draw, options)
    window.addEventListener('focus', draw, options)
    window.addEventListener('blur', draw, options)
    const observer = new ResizeObserver(draw)
    observer.observe(field)
    return () => {
      controller.abort()
      observer.disconnect()
      refresh.current = undefined
    }
  }, [input])
  useLayoutEffect(() => refresh.current?.(), [value, scope])
  return indicator
}
