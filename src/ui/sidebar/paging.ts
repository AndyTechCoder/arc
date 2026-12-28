import { cardScroll } from '../library/cardScroll'
import { holdMediaHover } from '../library/mediaMotion'
import { pulse } from '../common/haptics'
import { observeSidebarInput } from './sidebarInput'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  edgeReturn,
  libraryTravel,
  libraryProgress,
  libraryRelease,
  trackpadTravel,
  NewSpacePull,
  newSpaceTravel,
  newSpaceInput,
  pageProgress,
  recedingSidebar,
  settledProgress,
  releaseSpeed,
  swipeSpeed,
  settleTarget,
} from '../../shared/paging'
import {
  current,
  get,
  followsSpace,
  present,
  libraryDestination,
  showLibrary,
  type LibrarySection,
} from '../store'
import { markSidebarSwipe, trackSidebarSwipe, trackingPageSwipe } from '../browser/historySwipe'
import { focusContent, focusSpace } from '../browser/navigation'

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
  rail: number
  precise: boolean
  speed: number
  pull?: NewSpacePull
  clearHover?: () => void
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
      section: libraryDestination(s, true),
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
    const input = observeSidebarInput(app, () => !!drag)
    let idle: number | undefined
    let animation = 0
    let lastScroll = 0
    const cards = cardScroll()
    let scrollingCards = false
    let momentum = false
    let priorDelta = 0
    let touching = false
    let coasting = false
    const noMotion = () =>
      !get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches
    function edge(track: Tracking, travel: number, now: number, haptic: boolean) {
      const el = app!.querySelector<HTMLElement>('.new-space-edge')
      if (!el) return
      const pull = (track.pull ??= new NewSpacePull())
      if (pull.update(travel, now) && haptic) pulse('createSpace')
      el.classList.toggle('full', pull.full)
      el.style.setProperty('--ring', String(pull.ring))
      el.style.setProperty('--shown', String(pull.shown))
    }
    const progressFor = (t: Tracking) =>
      t.route.kind === 'end'
        ? newSpaceTravel(t.travel, t.width) / t.width
        : t.route.kind === 'library'
          ? libraryProgress(t.travel, t.width, t.route.opening, t.rail)
          : pageProgress(t.travel, t.width)
    function begin(route: Route, track: Tracking, event: WheelEvent) {
      trackSidebarSwipe(true)
      track.clearHover?.()
      track.clearHover = undefined
      flushSync(() => setStage(route))
      // Native phases identify continuous trackpad travel. Discrete
      // wheels and Shift-scroll still address the strip in CSS points.
      if (route.kind === 'library') {
        track.width = track.precise ? trackpadTravel : libraryTravel
        const library = app!.querySelector<HTMLElement>('.library')
        track.rail = library?.offsetWidth || libraryTravel
        if (library && route.section === 'media') track.clearHover = holdMediaHover(library, event)
      } else {
        const width = Math.min(innerWidth / 2, get().layout.sidebarWidth)
        track.width = route.kind === 'space' && track.precise ? width * 2 : width
      }
    }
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
      trackSidebarSwipe(false)
      drag?.clearHover?.()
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
      cards.stop()
      scrollingCards = false
      if (!drag) return
      clean()
      setStage(undefined)
    }
    function valid(track: Tracking) {
      const s = get()
      return (
        s.focused &&
        (!s.panel || s.panel.kind === 'theme' || followsSpace(s)) &&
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
        if (route.kind === 'space') focusSpace(route.id, 'switch')
        else if (route.kind === 'library') {
          showLibrary(route.opening ? route.section : undefined)
          if (!route.opening) focusContent()
        } else if (get().options.mode === 'browser')
          present({ kind: 'newSpace', swipe: progressFor(track) })
      })
      requestAnimationFrame(() => {
        delete app!.dataset.finishedSwipe
      })
    }
    function settle(released?: number) {
      if (!drag || animation) return
      const track = drag
      if (!valid(track)) return cancel()
      const from = progressFor(track)
      const end = track.route.kind === 'end'
      const speed = end ? 0 : releaseSpeed(track.speed, (released ?? track.last) - track.last)
      const to = end
        ? 0
        : track.route.kind === 'library' && track.precise
          ? libraryRelease(from, speed, track.rail)
          : settleTarget(from, speed)
      const start = performance.now()
      momentum = true
      if (end) {
        // A wheel without native phases has no lift event. Only count time
        // between actual samples, never the idle timeout after a quick flick.
        if (track.pull?.ready(released ?? track.last)) return finish(track, true)
      }
      if (noMotion()) return finish(track, !!to)
      function draw(now: number) {
        if (!valid(track)) return cancel()
        const progress = end
          ? from * edgeReturn(now - start)
          : settledProgress(from, to, speed, now - start)
        paint(track.route, progress)
        if (end) edge(track, progress * track.width, now, false)
        if (Math.abs(to - progress) <= 0.0005 || now - start >= 290) finish(track, !!to)
        else animation = requestAnimationFrame(draw)
      }
      animation = requestAnimationFrame(draw)
    }
    function resumeEdge(now: number) {
      if (!drag || !animation || drag.route.kind !== 'end') return
      cancelAnimationFrame(animation)
      animation = 0
      const offset = Number(style.getPropertyValue('--swipe-progress')) * drag.width
      drag.travel = newSpaceInput(offset, drag.width)
      drag.last = now - 42
      drag.speed = 0
      // The new gesture owns its own hold interval. Resuming a visible
      // ring is not a fresh threshold crossing for haptic feedback.
      drag.pull = new NewSpacePull()
      drag.pull.update(offset, now)
    }
    function wheel(e: WheelEvent) {
      let target = e.target instanceof Element ? e.target : null
      if (target?.matches('.theme-layer') && get().panel?.kind === 'theme')
        target =
          document
            .elementsFromPoint(e.clientX, e.clientY)
            .find((el) => el.closest('.sidebar,.library')) ?? null
      if (
        !target?.closest('.sidebar,.library') ||
        target.closest('.media-layer') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return
      const rail = target.closest('.space-dots')
      if (rail && (rail.scrollWidth > rail.clientWidth || rail.matches('.dragging-space'))) return
      const s = get()
      if (
        s.drag ||
        s.editing ||
        (s.panel && s.panel.kind !== 'theme' && !followsSpace(s)) ||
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
      // A late delta over the sidebar cannot turn a page's Back or
      // Forward gesture into a Space switch as well.
      if (!drag && trackingPageSwipe()) {
        e.preventDefault()
        return
      }
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        e.preventDefault()
        input.lines(target, dx / 10, now)
        return
      }
      if (coasting) {
        e.preventDefault()
        return
      }
      // A reversal or a strong new impulse starts a fresh gesture even
      // before the previous momentum tail would have expired.
      const fresh =
        (!touching && now - lastScroll > 175) ||
        (momentum &&
          !animation &&
          (priorDelta * dx < 0 || Math.abs(dx) > Math.max(20, Math.abs(priorDelta) * 1.8)))
      priorDelta = dx
      lastScroll = now
      if (fresh) {
        resumeEdge(now)
        momentum = false
        scrollingCards = false
      }
      if (momentum || animation) {
        e.preventDefault()
        return
      }
      if (s.library === 'spaces' && !drag) {
        const strip = target.closest('.manager-viewport')?.querySelector<HTMLElement>('.manager')
        if (!strip) return
        if (scrollingCards || dx < 0 || strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1) {
          if (strip.scrollWidth > strip.clientWidth) {
            e.preventDefault()
            markSidebarSwipe()
            cards.move(strip, dx, touching && !shift && !noMotion())
          }
          scrollingCards = true
          return
        }
      }
      e.preventDefault()
      if (!drag) {
        const route = destination(dx)
        drag = {
          route,
          width: 0,
          rail: 0,
          precise: touching && e.deltaMode === 0 && !shift,
          space: s.spaceId,
          library: s.library,
          last: now - 42,
          travel: 0,
          speed: 0,
        }
        begin(route, drag, e)
      }
      if (!s.library && drag.travel + dx * drag.route.direction < 0) {
        const route = destination(dx)
        if (drag.pull?.full && e.isTrusted && touching) pulse('createSpace')
        drag.pull = undefined
        drag.route = route
        drag.travel *= -1
        drag.speed = 0
        begin(route, drag, e)
      }
      const distance = dx * drag.route.direction
      drag.speed = swipeSpeed(drag.speed, distance, now - drag.last, drag.width)
      drag.travel += distance
      drag.last = now
      const progress = progressFor(drag)
      paint(drag.route, progress)
      if (drag.route.kind === 'end')
        edge(drag, progress * drag.width, now, e.isTrusted && e.deltaMode === 0 && !shift && touching)
      clearTimeout(idle)
      idle = window.setTimeout(() => settle(), touching ? 10000 : 82)
    }
    // Continuous input uses AppKit phase boundaries only. Chromium
    // retains hit testing and the wheel deltas for each gesture.
    const stop = window.arc.on('scrollPhase', (phase) => {
      if (phase === 'begin') {
        cards.stop()
        touching = true
        coasting = momentum = scrollingCards = false
        resumeEdge(performance.now())
        if (!animation && drag) {
          clearTimeout(idle)
          idle = window.setTimeout(() => settle(), 10000)
        }
      } else if (phase === 'cancel') {
        coasting = touching = false
        cancel()
      } else if (phase === 'stop') {
        cards.end()
        touching = coasting = false
      } else {
        cards.end()
        touching = false
        coasting = phase === 'momentum' && (!!drag || momentum)
        if (drag) settle(performance.now())
      }
    })
    function blur() {
      coasting = touching = false
      cancel()
    }
    app.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('pointerdown', cancel, true)
    window.addEventListener('keydown', cancel, true)
    window.addEventListener('blur', blur)
    window.addEventListener('resize', cancel)
    return () => {
      stop()
      input.stop()
      cards.stop()
      clean()
      app.removeEventListener('wheel', wheel)
      window.removeEventListener('pointerdown', cancel, true)
      window.removeEventListener('keydown', cancel, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('resize', cancel)
    }
  }, [])
  return { root, stage }
}
export type PageJourney = Extract<Route, { kind: 'space' | 'end' }>
