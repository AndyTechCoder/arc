import { pulse } from '../common/haptics'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  libraryTravel,
  pageProgress,
  recedingSidebar,
  settledProgress,
  settleTarget,
} from '../../shared/paging'
import { current, get, showLibrary, type LibrarySection } from '../store'
import { focusContent, focusSpace, moveSpace } from '../browser/navigation'

type Route =
  | { kind: 'space'; id: string; direction: number }
  | { kind: 'library'; section: LibrarySection; opening: boolean; direction: number }
  | { kind: 'end'; direction: number }

interface Tracking {
  route: Route
  space: string
  library?: LibrarySection
  last: number
  travel: number
  width: number
  speed: number
}

function destination(dx: number): Route {
  const s = get()
  if (s.library) return { kind: 'library', section: s.library, opening: false, direction: 1 }
  const { space } = current(s)
  const direction = Math.sign(dx)
  const index = s.data.spaces.findIndex((v) => v.id === space.id)
  const target = s.data.spaces[index + direction]
  if (target) return { kind: 'space', id: target.id, direction }
  if (direction < 0)
    return {
      kind: 'library',
      section: s.lastLibrary === 'boosts' ? 'media' : s.lastLibrary,
      opening: true,
      direction,
    }
  return { kind: 'end', direction }
}

export function usePaging() {
  const root = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Route>()
  useEffect(() => {
    const app = root.current
    if (!app) return
    let drag: Tracking | undefined
    let idle: number | undefined
    let animation = 0
    let lastScroll = 0
    let scrollingCards = false
    let detent = false
    let momentum = false
    let priorDelta = 0
    const style = app.style
    function paint(route: Route, progress: number) {
      if (route.kind === 'library') {
        const fraction = route.opening ? progress : 1 - progress
        const { opacity, scale } = recedingSidebar(fraction)
        style.setProperty('--library-fraction', String(fraction))
        style.setProperty('--sidebar-alpha', String(opacity))
        style.setProperty('--sidebar-scale', String(scale))
      } else {
        style.setProperty('--swipe-progress', String(progress))
        style.setProperty('--swipe-direction', String(route.direction))
      }
    }
    function clean() {
      for (const key of [
        '--library-fraction',
        '--sidebar-alpha',
        '--sidebar-scale',
        '--swipe-progress',
        '--swipe-direction',
      ])
        style.removeProperty(key)
      clearTimeout(idle)
      cancelAnimationFrame(animation)
      animation = 0
      drag = undefined
    }
    function cancel() {
      if (!drag) return
      clean()
      setStage(undefined)
    }
    function valid(track: Tracking) {
      const s = get()
      return (
        s.focused &&
        (!s.panel || s.panel.kind === 'theme') &&
        !s.editing &&
        !s.drag &&
        s.spaceId === track.space &&
        s.library === track.library
      )
    }
    function finish(track: Tracking, commit: boolean) {
      const { route } = track
      const allowed = valid(track)
      clean()
      if (!allowed || !commit) {
        setStage(undefined)
        return
      }
      // Match the last compositor frame when the authoritative selection
      // changes. Do not play a second entry animation at the destination.
      app!.dataset.finishedSwipe = 'true'
      flushSync(() => {
        setStage(undefined)
        if (route.kind === 'space') focusSpace(route.id)
        else if (route.kind === 'library') {
          showLibrary(route.opening ? route.section : undefined)
          if (!route.opening) focusContent()
        } else moveSpace(1, false)
      })
      requestAnimationFrame(() => {
        delete app!.dataset.finishedSwipe
      })
    }
    function settle() {
      if (!drag || animation) return
      const track = drag
      if (!valid(track)) return cancel()
      const from = pageProgress(track.travel, track.width)
      const speed = track.speed
      const to = settleTarget(from, speed)
      const start = performance.now()
      momentum = true
      if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches)
        return finish(track, !!to)
      function draw(now: number) {
        if (!valid(track)) return cancel()
        const progress = settledProgress(from, to, speed, now - start)
        paint(track.route, progress)
        if (Math.abs(to - progress) <= 0.0005 || now - start >= 290) finish(track, !!to)
        else animation = requestAnimationFrame(draw)
      }
      animation = requestAnimationFrame(draw)
    }
    function wheel(e: WheelEvent) {
      let target = e.target instanceof Element ? e.target : null
      if (target?.matches('.theme-layer') && get().panel?.kind === 'theme')
        target =
          document
            .elementsFromPoint(e.clientX, e.clientY)
            .find((el) => el.closest('.sidebar,.library')) ?? null
      if (!target?.closest('.sidebar,.library') || e.ctrlKey || e.metaKey || e.altKey) return
      const rail = target.closest('.space-dots')
      if (rail && (rail.scrollWidth > rail.clientWidth || rail.matches('.dragging-space'))) return
      const s = get()
      if (
        s.drag ||
        s.editing ||
        (s.panel && s.panel.kind !== 'theme') ||
        s.mediaFullscreen ||
        s.intro ||
        !s.focused
      )
        return
      const shift = e.shiftKey && !e.deltaX
      const dx =
        (shift ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 10 : e.deltaMode === 2 ? libraryTravel : 1)
      if (!dx || (!shift && Math.abs(e.deltaY) > Math.abs(dx))) return
      const now = performance.now()
      // A reversal or a strong new impulse starts a fresh gesture even
      // before the previous momentum tail would have expired.
      const fresh =
        now - lastScroll > 175 ||
        (momentum &&
          !animation &&
          (priorDelta * dx < 0 || Math.abs(dx) > Math.max(20, Math.abs(priorDelta) * 1.8)))
      priorDelta = dx
      lastScroll = now
      if (fresh) {
        momentum = false
        scrollingCards = false
      }
      if (momentum || animation) {
        e.preventDefault()
        return
      }
      if (s.library === 'spaces' && !drag) {
        const strip = target.closest('.manager')
        if (!strip) return
        if (scrollingCards || dx < 0 || strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1) {
          scrollingCards = true
          return
        }
      }
      e.preventDefault()
      if (!drag) {
        detent = false
        const route = destination(dx)
        const width =
          route.kind === 'library' ? libraryTravel : Math.min(innerWidth / 2, s.layout.sidebarWidth)
        drag = {
          route,
          width,
          space: s.spaceId,
          library: s.library,
          last: now - 42,
          travel: 0,
          speed: 0,
        }
        flushSync(() => setStage(route))
      }
      if (!s.library && drag.travel + dx * drag.route.direction < 0) {
        const route = destination(dx)
        drag.route = route
        drag.width =
          route.kind === 'library' ? libraryTravel : Math.min(innerWidth / 2, s.layout.sidebarWidth)
        drag.travel *= -1
        drag.speed = 0
        flushSync(() => setStage(route))
      }
      const distance = dx * drag.route.direction
      const dt = Math.max(8, now - drag.last)
      const velocity = (distance * 1000) / (dt * drag.width)
      drag.speed = drag.travel === 0 ? velocity : 0.36 * drag.speed + 0.64 * velocity
      drag.travel += distance
      drag.last = now
      const next = drag.travel >= drag.width / 2
      if (next !== detent && e.isTrusted && e.deltaMode === 0 && !shift && drag.route.kind !== 'end')
        pulse('page')
      detent = next
      paint(drag.route, pageProgress(drag.travel, drag.width))
      clearTimeout(idle)
      idle = window.setTimeout(settle, 82)
    }
    app.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('pointerdown', cancel, true)
    window.addEventListener('keydown', cancel, true)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    return () => {
      clean()
      app.removeEventListener('wheel', wheel)
      window.removeEventListener('pointerdown', cancel, true)
      window.removeEventListener('keydown', cancel, true)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
    }
  }, [])
  return { root, stage }
}
export type PageJourney = Extract<Route, { kind: 'space' | 'end' }>
