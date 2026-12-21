import type { PointerEvent as ReactPointer } from 'react'
import { movePane, paneDragIndex, paneLengths } from '../../shared/splitLayout'
import type { ID } from '../../shared/types'
import { pulse } from '../common/haptics'
import { suppressDragClick } from '../common/suppressDragClick'
import { current, get, organize, subscribe, update } from '../store'
import { focusContent } from './navigation'

function settle(areas: Map<HTMLElement, DOMRect>) {
  requestAnimationFrame(() => {
    if (get().drag || !get().data.settings.animations) return
    for (const [frame, old] of areas) {
      if (!frame.isConnected || !frame.matches('.split.visible')) continue
      const next = frame.getBoundingClientRect()
      if (!next.width || !next.height) continue
      const x = old.left - next.left,
        y = old.top - next.top
      if (
        Math.abs(x) < 0.25 &&
        Math.abs(y) < 0.25 &&
        old.width === next.width &&
        old.height === next.height
      )
        continue
      const from =
        'translate(' +
        x +
        'px,' +
        y +
        'px) scale(' +
        old.width / next.width +
        ',' +
        old.height / next.height +
        ')'
      frame.animate(
        [
          { transformOrigin: '0 0', transform: from },
          { transformOrigin: '0 0', transform: 'none' },
        ],
        { duration: 218, easing: 'cubic-bezier(.2,.82,.22,1)' },
      )
    }
  })
}

export function beginPaneDrag(e: ReactPointer<HTMLElement>, pageId: ID) {
  const target = e.target as Element
  const toolbar = target.closest<HTMLElement>('.page-toolbar')
  if (
    !toolbar ||
    e.button !== 0 ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey ||
    target.closest('input,button:not(.toolbar-url),a,textarea,[contenteditable=true],.dev-results')
  )
    return
  const state = get()
  const { tab } = current(state)
  if (
    !tab ||
    tab.pages.length < 2 ||
    state.peek ||
    state.drag ||
    state.library ||
    state.panel ||
    state.mediaFullscreen ||
    state.permissions.length ||
    state.sheet ||
    state.editing
  )
    return
  const from = tab.pages.findIndex((p) => p.id === pageId)
  if (from < 0) return
  const frame = e.currentTarget
  const surface = frame.parentElement!
  const rect = frame.getBoundingClientRect()
  const bounds = surface.getBoundingClientRect()
  const startX = e.clientX,
    startY = e.clientY
  const dx = startX - rect.x,
    dy = startY - rect.y
  const vertical = tab.axis === 'vertical'
  const lengths = paneLengths(
    tab.weights,
    tab.axis,
    vertical ? bounds.height : bounds.width,
    devicePixelRatio,
  )
  const pointer = e.pointerId
  const owner = target.closest<HTMLElement>('.toolbar-url') ?? toolbar
  const guard = new AbortController()
  const events = { signal: guard.signal }
  const source = tab
  const matches = () => {
    const s = get()
    const active = current(s).tab
    return (
      frame.isConnected &&
      !s.peek &&
      !s.mediaFullscreen &&
      !s.sheet &&
      !s.library &&
      !s.panel &&
      active?.id === source.id &&
      active.axis === source.axis &&
      active.pages.length === source.pages.length &&
      active.pages.every(
        (page, i) => page.id === source.pages[i].id && active.weights[i] === source.weights[i],
      )
    )
  }
  let started = false
  let to = from
  let stopWatching: (() => void) | undefined
  function move(ev: PointerEvent) {
    if (ev.pointerId !== pointer || !(ev.buttons & 1)) return
    const x = ev.clientX - startX,
      y = ev.clientY - startY
    if (!started) {
      if (Math.hypot(x, y) < 5) return
      if (!matches() || get().drag) return finish()
      started = true
      document.body.classList.add('grabbing')
      surface.style.setProperty('--grab-origin', dx + 'px ' + dy + 'px')
      stopWatching = subscribe(() => {
        if (!matches() || get().drag?.pageId !== pageId) finish()
      })
    }
    // Move the card at pointer frequency. Only the gap crossing a divider
    // needs React work. Underlying page IDs and guest views never change.
    surface.style.setProperty('--grab-x', x + 'px')
    surface.style.setProperty('--grab-y', y + 'px')
    const at = vertical ? ev.clientY - bounds.top : ev.clientX - bounds.left
    const next = paneDragIndex(lengths, at, to)
    if (to === next && get().drag?.pageId === pageId) return
    if (to !== next) pulse('reorder')
    to = next
    update((s) => {
      s.drag = { ids: [], x: startX, y: startY, dx, dy, pageId, pane: { tabId: source.id, from, to } }
    })
  }
  function finish(ev?: PointerEvent) {
    if (guard.signal.aborted || (ev && ev.pointerId !== pointer)) return
    guard.abort()
    stopWatching?.()
    if (owner.hasPointerCapture(pointer)) owner.releasePointerCapture(pointer)
    if (!started) return
    document.body.classList.remove('grabbing')
    if (ev?.type !== 'pointercancel') suppressDragClick(pointer)
    const drop =
      ev?.type === 'pointerup' &&
      matches() &&
      ev.clientX >= bounds.left &&
      ev.clientX <= bounds.right &&
      ev.clientY >= bounds.top &&
      ev.clientY <= bounds.bottom
    const positions = new Map(
      Array.from(
        surface.querySelectorAll<HTMLElement>('.page-frame.split.visible'),
        (el) => [el, el.getBoundingClientRect()] as const,
      ),
    )
    for (const prop of ['--grab-origin', '--grab-x', '--grab-y']) surface.style.removeProperty(prop)
    if (get().drag?.pageId !== pageId) return
    if (drop && to !== from)
      organize('Move Split Pane', (s) => {
        const active = current(s).tab
        if (active?.id === source.id && active.pages[from]?.id === pageId && active.axis === source.axis)
          movePane(active, pageId, to)
        s.drag = undefined
      })
    else
      update((s) => {
        s.drag = undefined
      })
    settle(positions)
    if (drop) focusContent()
  }
  owner.setPointerCapture(pointer)
  window.addEventListener('pointermove', move, events)
  window.addEventListener('pointerup', finish, events)
  window.addEventListener('pointercancel', finish, events)
  owner.addEventListener('lostpointercapture', finish, events)
  window.addEventListener('blur', () => finish(), events)
  window.addEventListener('resize', () => finish(), events)
  window.addEventListener(
    'keydown',
    (ev) => {
      if (!started || ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopImmediatePropagation()
      finish()
    },
    { ...events, capture: true },
  )
}
