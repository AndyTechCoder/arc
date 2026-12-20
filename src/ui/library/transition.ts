import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { recedingSidebar, settledProgress } from '../../shared/paging'
import type { LibrarySection } from '../store'

interface Slide {
  position: () => number
  stop: () => void
}

// Keep the page, outgoing Space and rail on the same clock. The page keeps
// its original width, even when the Spaces collection fills the window.
function slide(root: HTMLElement, from: number, to: number, done: () => void): Slide {
  const frames = 36
  const duration = 290
  const progress = (t: number) => settledProgress(from, to, 0, t)
  const positions = Array.from({ length: frames + 1 }, (_, i) => progress((duration * i) / frames))
  const timing = { duration, fill: 'both' as const, id: 'library-slide' }
  const rail = root.querySelector<HTMLElement>('.library')!
  const clock = rail.animate(
    positions.map((p) => ({ transform: 'translateX(' + (p - 1) * 100 + '%)' })),
    timing,
  )
  const parts = [clock]
  const page = positions.map((p) => ({
    transform: 'translateX(calc((var(--library-width) - var(--home-start)) * ' + p + '))',
  }))
  for (const node of root.querySelectorAll<HTMLElement>('.panes,.empty-lift'))
    parts.push(node.animate(page, timing))
  const sidebar = root.querySelector<HTMLElement>('.sidebar')
  if (sidebar) {
    const floating = root.classList.contains('library-from-hidden')
    const rows = positions.map((p) => {
      const { opacity, scale } = recedingSidebar(p, true)
      return {
        opacity: floating ? 1 : opacity,
        transform: floating
          ? 'translateX(calc((var(--home-start, 10px) - var(--library-width)) * ' + (2 * p) / 3 + '))'
          : 'scale(' + scale + ')',
      }
    })
    parts.push(sidebar.animate(rows, timing))
  }
  clock.onfinish = done
  return {
    position: () => progress(Number(clock.currentTime)),
    stop: () => {
      clock.onfinish = null
      for (const animation of parts) animation.cancel()
    },
  }
}

export function useLibraryTransition(
  root: RefObject<HTMLElement | null>,
  section: LibrarySection | undefined,
  swiping: boolean,
  animate: boolean,
  floating: boolean,
) {
  const [retained, retain] = useState<LibrarySection>()
  const previous = useRef(section)
  const lastFloating = useRef(floating)
  const active = useRef<Slide | undefined>(undefined)
  const changing = !!section !== !!previous.current
  const moving =
    !swiping && animate && (changing || !!retained) && !root.current?.hasAttribute('data-finished-swipe')
  const page = section ?? (moving ? (retained ?? previous.current) : undefined)
  const floatingOrigin = moving && lastFloating.current
  useLayoutEffect(() => {
    if (!moving) lastFloating.current = floating
  }, [floating, moving])
  useLayoutEffect(() => {
    const app = root.current
    const before = previous.current
    previous.current = section
    const prior = active.current
    const from = prior?.position() ?? (before ? 1 : 0)
    prior?.stop()
    active.current = undefined
    if (
      !app ||
      !animate ||
      swiping ||
      !!section === !!before ||
      app.hasAttribute('data-finished-swipe') ||
      !app.querySelector('.library')
    ) {
      retain(undefined)
      return
    }
    retain(section ?? before)
    active.current = slide(app, from, section ? 1 : 0, () => {
      active.current?.stop()
      active.current = undefined
      flushSync(() => retain(undefined))
    })
  }, [section, swiping, animate, root])
  useLayoutEffect(() => () => active.current?.stop(), [])
  return { moving, page, floatingOrigin }
}
