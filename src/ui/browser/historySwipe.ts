import { historyDistance, type HistoryPhase } from '../../shared/historySwipe'
import { backToReferrer } from '../../shared/workspace'
import {
  current,
  get,
  followsSpace,
  liveViews,
  pageById,
  showLibrary,
  type BrowserState,
} from '../store'
import { guestAction, moveSpace, focusContent } from './navigation'

export function windowHistoryPhases(notify: (phase: HistoryPhase) => void) {
  const phase = window.arc.on('scrollPhase', notify)
  const travel = window.arc.on('historyTravel', notify)
  return () => {
    phase()
    travel()
  }
}

let lastGesture = -Infinity
let sidebarTracking = false
// A hover preview belongs to its row. An explicit folder search, a menu
// or an editor keeps the gesture until the user dismisses it.
export function allowsSidebarSwipe(s: BrowserState) {
  const panel = s.panel
  if (!panel || panel.kind === 'theme' || followsSpace(s)) return true
  return (
    (panel.kind === 'recentPages' ||
      panel.kind === 'appPreview' ||
      panel.kind === 'pull' ||
      (panel.kind === 'folder' && panel.hover === true)) &&
    !document.querySelector('.tab-preview[data-menu]')
  )
}

export function trackingSidebarSwipe() {
  return sidebarTracking
}

export function markSidebarSwipe() {
  lastGesture = performance.now()
  // Native gestures and side buttons don't necessarily send a DOM wheel.
  document.dispatchEvent(new Event('arc:sidebar-swipe'))
}

// A held swipe outlives the short suppression interval for duplicate
// events. The sidebar keeps ownership through its entire return spring.
export function trackSidebarSwipe(active: boolean) {
  if (active === sidebarTracking) return
  sidebarTracking = active
  if (active) markSidebarSwipe()
  else lastGesture = performance.now()
}
export function trackingPageSwipe() {
  return !!document.querySelector('.page-frame.visible .history-swipe.shown')
}

// macOS may also send a discrete swipe with three-finger navigation
// enabled. A swipe above the page and one above the sidebar have distinct
// actions. Suppress a second trip if a trackpad reports both event streams.
export function nativeSwipe({ x, y, direction }: { x: number; y: number; direction: 'left' | 'right' }) {
  const s = get()
  if (
    sidebarTracking ||
    performance.now() - lastGesture < 250 ||
    trackingPageSwipe() ||
    !s.focused ||
    !allowsSidebarSwipe(s) ||
    s.editing ||
    s.drag ||
    s.intro ||
    s.mediaFullscreen
  )
    return
  let target = document.elementFromPoint(x, y)
  if (s.panel?.kind === 'theme') {
    if (!target?.matches('.theme-layer')) return
    target = document.elementsFromPoint(x, y).find((el) => el.closest('.sidebar,.library')) ?? null
    if (!target) return
  }
  if (target?.closest('.sidebar,.library')) {
    markSidebarSwipe()
    if (s.library && direction === 'left') {
      showLibrary()
      focusContent()
    } else if (!s.library) moveSpace(direction === 'left' ? 1 : -1, false)
    return
  }
  if (s.library || s.panel) return
  const id = target?.closest<HTMLElement>('.page-frame.visible')?.dataset.page
  const page = id ? pageById(s, id) : current(s).page
  if (page) void guestAction(direction === 'right' ? 'pageBack' : 'forward', page)
}

export function swipeHistory(id: string, distance: number, released: boolean, internal?: HTMLElement) {
  const s = get()
  const surface = internal ?? liveViews.get(id)?.parentElement
  const indicator = surface?.querySelector<HTMLElement>('.history-swipe')
  if (!indicator) return
  const page = pageById(s, id)
  const status = s.awake[id]
  const stack = s.webUIHistory[id]
  const back = distance < 0
  const enabled = back
    ? status?.back || !!stack?.index || s.little?.id === id || backToReferrer(s.data, id, s.spaceId)
    : status?.forward || (stack && stack.index < stack.entries.length - 1)
  const allowed =
    !!page &&
    !sidebarTracking &&
    enabled &&
    !!distance &&
    !s.mediaFullscreen &&
    !s.panel &&
    !s.sheet &&
    !s.library &&
    !s.drag &&
    !s.editing &&
    s.focused &&
    !status?.loading &&
    (!s.peek || s.peek.id === id) &&
    !!indicator.closest('.page-frame.visible')
  const progress = Math.min(1, Math.abs(distance) / historyDistance)
  if (allowed && !released) {
    indicator.classList.remove('fading')
    indicator.classList.add('shown')
  } else if (indicator.classList.contains('shown')) {
    indicator.classList.remove('shown')
    // Keep the live page behind the transparent window until the ellipse
    // has faded out in place. Reduce Motion has no transition to wait for.
    const fade = indicator.getAnimations().find((a) => a.playState === 'running')
    if (fade) {
      indicator.classList.add('fading')
      const clear = () => indicator.classList.remove('fading')
      void fade.finished.then(clear, clear)
    }
  }
  if (!allowed) return
  const now = performance.now()
  if (released) {
    if (progress >= 1 && now - lastGesture > 250) {
      lastGesture = now
      void guestAction(back ? 'swipeBack' : 'forward', page)
    }
    return
  }
  const x = progress * 70
  indicator.style.setProperty('--shade', String(Math.min(0.65, Math.max(0.25, progress))))
  indicator.classList.toggle('reverse', !back)
  indicator.classList.toggle('ready', progress >= 1)
  indicator.style.setProperty('--distance', x + 'px')
}
