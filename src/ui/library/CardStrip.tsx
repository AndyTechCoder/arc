import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { spaceCardsWidth, spaceCardRange } from '../../shared/paging'

export function CardStrip({
  count,
  children,
}: {
  count: number
  children: (start: number, end: number) => ReactNode
}) {
  const [shown, showCards] = useState(() => spaceCardRange(0, innerWidth, count))
  const visible = useRef(shown)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const viewport = box.current!
    const library = viewport.closest<HTMLElement>('.library')!
    const strip = viewport.querySelector<HTMLElement>('.manager')!
    const track = viewport.querySelector<HTMLElement>('.manager-track')!
    const knob = track.querySelector('i')!
    let hide = 0
    let range = 0
    let travel = 0
    let press: { pointer: number; x: number; start: number } | undefined
    function reveal(scrolling = false) {
      const next = spaceCardRange(strip.scrollLeft, strip.clientWidth, count)
      if (visible.current.start === next.start && visible.current.end === next.end) return
      visible.current = next
      // A scrollbar jump can move hundreds of cards in one frame.
      if (scrolling) flushSync(() => showCards(next))
      else showCards(next)
    }
    const controller = new AbortController()
    const { signal } = controller
    function position() {
      const offset = strip.scrollLeft
      knob.style.translate = (range ? (offset / range) * travel : 0) + 'px'
      track.setAttribute('aria-valuenow', String(Math.round(offset)))
    }
    function measure() {
      // The collection uses a 112 pt rail and 24 pt insets when it
      // fills the available width. A fitting pair measures 744.5 pt.
      viewport.toggleAttribute(
        'data-overflow',
        library.getBoundingClientRect().width < spaceCardsWidth(count),
      )
      reveal()
      range = Math.max(0, strip.scrollWidth - strip.clientWidth)
      track.hidden = range === 0
      if (!range) return
      const length = track.clientWidth
      const width = Math.max(24, (strip.clientWidth / strip.scrollWidth) * length - 4)
      travel = Math.max(1, length - 4 - width)
      knob.style.width = width + 'px'
      track.setAttribute('aria-valuemax', String(range))
      position()
    }
    function show() {
      reveal(true)
      position()
      clearTimeout(hide)
      track.toggleAttribute('data-visible', true)
      hide = window.setTimeout(() => track.removeAttribute('data-visible'), 700)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(library)
    measure()
    strip.addEventListener('scroll', show, { passive: true, signal })
    track.addEventListener(
      'pointerdown',
      (e) => {
        if (!e.isPrimary || e.button !== 0 || !range) return
        e.preventDefault()
        const rect = knob.getBoundingClientRect()
        if (e.clientX < rect.left || e.clientX > rect.right) {
          strip.scrollLeft += (e.clientX < rect.left ? -1 : 1) * strip.clientWidth
          return
        }
        press = { pointer: e.pointerId, x: e.clientX, start: strip.scrollLeft }
        track.setPointerCapture(e.pointerId)
      },
      { signal },
    )
    track.addEventListener(
      'pointermove',
      (e) => {
        if (!press || press.pointer !== e.pointerId || !range) return
        strip.scrollLeft = press.start + ((e.clientX - press.x) * range) / travel
      },
      { signal },
    )
    track.addEventListener(
      'lostpointercapture',
      () => {
        press = undefined
      },
      { signal },
    )
    track.addEventListener(
      'keydown',
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey || !range) return
        switch (e.key) {
          case 'ArrowLeft':
            strip.scrollLeft -= 10
            break
          case 'ArrowRight':
            strip.scrollLeft += 10
            break
          case 'PageUp':
            strip.scrollLeft -= strip.clientWidth
            break
          case 'PageDown':
            strip.scrollLeft += strip.clientWidth
            break
          case 'Home':
            strip.scrollLeft = 0
            break
          case 'End':
            strip.scrollLeft = range
            break
          default:
            return
        }
        e.preventDefault()
        e.stopPropagation()
      },
      { signal },
    )
    return () => {
      clearTimeout(hide)
      observer.disconnect()
      controller.abort()
    }
  }, [count])
  return (
    <div className="manager-viewport" ref={box}>
      <div className="manager" id={id}>
        {children(shown.start, shown.end)}
      </div>
      <div
        className="manager-track"
        role="scrollbar"
        tabIndex={0}
        aria-label="Scroll Spaces"
        aria-orientation="horizontal"
        aria-controls={id}
        aria-valuemin={0}
      >
        <i />
      </div>
    </div>
  )
}
