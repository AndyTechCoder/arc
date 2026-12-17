import { useLayoutEffect, useRef } from 'react'

// The first five rows stay still. Crossing either edge scrolls by a
// complete 50 pt row. A wrap crosses the same distance as scrolling from
// end to end in the reference recording (roughly 160 ms).
export function useResultScroll(
  index: number,
  count: number,
  notice: boolean,
  query: string,
  motion: boolean,
) {
  const list = useRef<HTMLDivElement>(null)
  const target = useRef(0)
  const prior = useRef(query)
  useLayoutEffect(() => {
    const el = list.current
    if (!el) return
    const changed = prior.current !== query
    prior.current = query
    const pitch = 50
    const max = Math.max(0, el.scrollHeight - el.clientHeight)
    const y = index * pitch
    const start = el.scrollTop
    const intoView = Math.max(
      0,
      Math.min(max, Math.min(y, Math.max(target.current, y + 46 - el.clientHeight))),
    )
    target.current = intoView
    let id = 0
    if (!motion || changed || matchMedia('(prefers-reduced-motion: reduce)').matches)
      el.scrollTop = intoView
    else if (Math.abs(start - intoView) > 0.5) {
      const begin = performance.now()
      function frame(time: number) {
        const t = Math.max(0, Math.min(1, (time - begin) / 160))
        el!.scrollTop = start + (intoView - start) * t
        if (t < 1) id = requestAnimationFrame(frame)
      }
      id = requestAnimationFrame(frame)
    }
    function wheel() {
      cancelAnimationFrame(id)
      id = requestAnimationFrame(() => {
        target.current = el!.scrollTop
      })
    }
    el.addEventListener('wheel', wheel, { passive: true })
    return () => {
      el.removeEventListener('wheel', wheel)
      cancelAnimationFrame(id)
    }
  }, [index, count, notice, query, motion])
  return list
}
