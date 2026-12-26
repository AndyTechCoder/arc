import { historyDistance } from '../../shared/historySwipe'
import { backToReferrer } from '../../shared/workspace'
import { current, get, followsSpace, liveViews, pageById, showLibrary } from '../store'
import { guestAction, moveSpace, focusContent } from './navigation'

let lastGesture = -Infinity
export function markSidebarSwipe() {
  lastGesture = performance.now()
}

// macOS may also send a discrete swipe with three-finger navigation
// enabled. A swipe above the page and one above the sidebar have distinct
// actions. Suppress a second trip if a trackpad reports both event streams.
export function nativeSwipe({ x, y, direction }: { x: number; y: number; direction: 'left' | 'right' }) {
  const s = get()
  if (
    performance.now() - lastGesture < 250 ||
    !s.focused ||
    (s.panel && s.panel.kind !== 'theme' && !followsSpace(s)) ||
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
  const progress = Math.abs(distance) / historyDistance
  indicator.classList.toggle('shown', !!allowed && !released)
  if (!allowed) return
  const now = performance.now()
  if (released) {
    if (progress >= 1 && now - lastGesture > 250) {
      lastGesture = now
      void guestAction(back ? 'swipeBack' : 'forward', page)
    }
    return
  }
  const x = Math.min(progress, 1) * 64 + 10 * (1 - Math.exp(-Math.max(0, progress - 1)))
  indicator.classList.toggle('reverse', !back)
  indicator.classList.toggle('ready', progress >= 1)
  indicator.style.setProperty('--distance', x + 'px')
}
