import { useLayoutEffect, useRef } from 'react'

// In Arc the middle of a 500 pt history wrap advances by about 65 pt
// per 60 Hz frame. The observed offsets fit a 200 ms half cosine with
// about two frames already elapsed when the new selection is painted.
// Interpolate from zero to the first visible frame on faster displays.
// A single step keeps pace with key repeat. Actions has a slower ease-out.
export function resultTravel(distance: number, elapsed: number, actions: boolean) {
  if (elapsed <= 0) return 0
  const length = Math.abs(distance)
  if (actions) {
    const duration = Math.min(160, Math.max(90, length * 0.32))
    return distance * (1 - (1 - Math.min(1, elapsed / duration)) ** 3)
  }
  if (length <= 50) return distance * Math.min(1, elapsed / 16)
  const duration = Math.min(200, length * 0.4)
  const progress = elapsed / duration + 1 / 6
  if (progress >= 1) return distance
  const firstFrame = 1 / 4
  const eased = (1 - Math.cos(Math.PI * Math.max(firstFrame, progress))) / 2
  return distance * eased * Math.min(1, elapsed / (duration / 12))
}

type Scroll = { start: number; end: number; begin: number; actions: boolean }

export function useResultScroll(
  index: number,
  count: number,
  notice: boolean,
  query: string,
  motion: boolean,
  actions: boolean,
) {
  const list = useRef<HTMLDivElement>(null)
  const target = useRef(0)
  const scroll = useRef<Scroll | null>(null)
  const moved = useRef(false)
  const prior = useRef(query)
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const changed = prior.current !== query
    prior.current = query
    // Typing normally leaves the first result selected. Measuring the
    // newly committed rows here forces layout on every keystroke. Until
    // the list moves, the first row is already at its destination.
    let id = 0
    function mark() {
      moved.current = true
    }
    function wheel() {
      scroll.current = null
      mark()
      cancelAnimationFrame(id)
      id = requestAnimationFrame(() => {
        target.current = el!.scrollTop
      })
    }
    el.addEventListener('scroll', mark, { once: true })
    el.addEventListener('wheel', wheel, { passive: true })
    const cleanup = () => {
      el.removeEventListener('scroll', mark)
      el.removeEventListener('wheel', wheel)
      cancelAnimationFrame(id)
    }
    if (!index && !target.current && !moved.current) return cleanup
    const pitch = 50
    const max = Math.max(0, el.scrollHeight - el.clientHeight)
    const style = getComputedStyle(el)
    const visible = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
    const y = index * pitch
    const start = el.scrollTop
    const intoView = Math.max(0, Math.min(max, Math.min(y, Math.max(target.current, y + 46 - visible))))
    target.current = intoView
    moved.current = start !== 0
    if (!motion || changed || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scroll.current = null
      el.scrollTop = intoView
    } else if (Math.abs(start - intoView) > 0.5) {
      // A held arrow can reach four more visible choices while wrapping.
      // Keep the original time and distance as long as the edge is unchanged.
      const last = scroll.current
      const next =
        last?.end === intoView && last.actions === actions
          ? last
          : { start, end: intoView, begin: performance.now(), actions }
      scroll.current = next
      const distance = next.end - next.start
      function frame(time: number) {
        const step = resultTravel(distance, time - next.begin, actions)
        el!.scrollTop = next.start + step
        if (step !== distance) id = requestAnimationFrame(frame)
        else scroll.current = null
      }
      id = requestAnimationFrame(frame)
    } else scroll.current = null
    return cleanup
  }, [index, count, notice, query, motion, actions])
  return list
}
