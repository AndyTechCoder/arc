import { useLayoutEffect, useRef } from 'react'

// A 500 pt wrap in the history list takes about 160 ms. Holding an
// arrow key advances by a row in one or two frames. In Actions a single
// step slows down over roughly three 30 Hz frames instead.
export function resultTravel(distance: number, elapsed: number, actions: boolean) {
  const duration = Math.min(160, Math.max(actions ? 90 : 16, Math.abs(distance) * 0.32))
  const t = Math.max(0, Math.min(1, elapsed / duration))
  return distance * (actions ? 1 - (1 - t) ** 3 : t)
}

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
    if (!motion || changed || matchMedia('(prefers-reduced-motion: reduce)').matches)
      el.scrollTop = intoView
    else if (Math.abs(start - intoView) > 0.5) {
      const begin = performance.now()
      const distance = intoView - start
      function frame(time: number) {
        const step = resultTravel(distance, time - begin, actions)
        el!.scrollTop = start + step
        if (step !== distance) id = requestAnimationFrame(frame)
      }
      id = requestAnimationFrame(frame)
    }
    return cleanup
  }, [index, count, notice, query, motion, actions])
  return list
}
