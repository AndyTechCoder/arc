import { useLayoutEffect, useRef } from 'react'
import { get } from '../store'

const reduced = matchMedia('(prefers-reduced-motion: reduce)')

// The search field, scrolling list and category bar leave together.
// The two pages cover different distances under a stationary header.
const emoji = -264
const symbols = 248

function move(page: HTMLElement, icons: boolean, start: number, end: number) {
  const x = (n: number) => ({ transform: 'translateX(' + n + 'px)' })
  const anim = page.animate([x(start), x(end)], {
    duration: 210,
    easing: 'linear(0, .23 15.87%, .46 31.75%, .746 47.62%, .89 79.37%, .993 95.24%, 1)',
    fill: 'both',
  })
  anim.id = icons ? 'space-icon-symbols' : 'space-icon-emoji'
  return anim
}
function offset(el: HTMLElement) {
  return new DOMMatrixReadOnly(getComputedStyle(el).transform).m41
}

export function useIconMotion() {
  const page = useRef<HTMLDivElement>(null)
  const resume = useRef<number | undefined>(undefined)
  const flight = useRef<{ outgoing: HTMLElement; stop: () => void } | undefined>(undefined)
  useLayoutEffect(() => {
    const stop = () => flight.current?.stop()
    reduced.addEventListener('change', stop)
    return () => {
      reduced.removeEventListener('change', stop)
      stop()
    }
  }, [])

  function slide(toIcons: boolean) {
    resume.current = undefined
    const live = page.current
    if (!live || !get().data.settings.animations || reduced.matches) {
      flight.current?.stop()
      return
    }
    // A rapid reversal starts from the two positions on screen. Copy
    // only the visible page of this picker, never the active controls.
    const leaving = flight.current ? offset(live) : 0
    const entering = flight.current ? offset(flight.current.outgoing) : toIcons ? symbols : emoji
    const returning = flight.current?.outgoing
    const query = returning?.querySelector('input')?.value
    resume.current = returning?.querySelector('.symbol-scroll')?.scrollTop
    flight.current?.stop()
    const outgoing = live.cloneNode(true) as HTMLDivElement
    outgoing.inert = true
    outgoing.setAttribute('aria-hidden', 'true')
    if (live.querySelector('input:focus')) outgoing.dataset.ring = ''
    outgoing.querySelector('input')?.removeAttribute('aria-label')
    live.after(outgoing)
    const scroller = outgoing.querySelector('.symbol-scroll')
    if (scroller) scroller.scrollTop = live.querySelector('.symbol-scroll')?.scrollTop ?? 0

    const exit = move(outgoing, !toIcons, leaving, toIcons ? emoji : symbols)
    const enter = move(live, toIcons, entering, 0)
    function stop() {
      if (flight.current?.outgoing !== outgoing) return
      flight.current = undefined
      exit.cancel()
      enter.cancel()
      outgoing.remove()
    }
    flight.current = { outgoing, stop }
    exit.onfinish = stop
    return query
  }
  function scrollPosition(initial: number) {
    const position = resume.current ?? initial
    resume.current = undefined
    return position
  }
  return { page, slide, scrollPosition }
}
