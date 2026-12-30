import { suppressDragClick } from '../common/suppressDragClick'
import { releasePress } from './press'
import { pulse } from '../common/haptics'
import type { PointerEvent as ReactPointer } from 'react'
import type { ID } from '../../shared/types'
import { webURL } from '../../shared/urls'
import {
  favoriteGrid,
  favoriteDrop,
  offeredSlot,
  dragSpaceDirection,
  edgeHoldTime,
  spaceIconHoldTime,
} from '../../shared/sidebar'
import { rowDrop, rowSplitDelay, paneDrop, splitDragSize } from '../../shared/splitDrop'
import {
  descendants,
  pinsCollapsed,
  selectionContents,
  selectionRoots,
  duplicate,
  locate,
  MAX_FAVORITES,
  tabById,
  tabInSpace,
  tabsIn,
  selectTab,
} from '../../shared/workspace'
import {
  current,
  get,
  organize,
  selectInWindow,
  update,
  request,
  notifyError,
  type BrowserState,
} from '../store'
import { joinTabs, moveTo, copyNavigation, revealItem, focusSpace } from '../browser/navigation'

export type Drag = NonNullable<BrowserState['drag']>
function targetAt(drag: Drag, x: number, y: number, excluded: Set<ID>, ready?: ID): Partial<Drag> {
  const el = document.elementFromPoint(x, y)
  const state = get()
  const { tab, space, profile } = current(state)
  const spaceId = space.id
  const spaceButton = el?.closest<HTMLElement>('[data-space]')
  if (spaceButton?.dataset.space)
    return { target: { spaceId: spaceButton.dataset.space, zone: 'pinned' } }
  // The collapsed name spans both gutters, including the area we would
  // otherwise offer for the first Favorite when its grid is empty.
  if (space.pinned.length && pinsCollapsed(state.data, space, state.layout)) {
    const header = document.querySelector('.space-page.outgoing .space-heading.collapsed')
    const deck = header?.closest('.space-deck')?.getBoundingClientRect()
    const box = header?.getBoundingClientRect()
    if (
      box &&
      deck &&
      y >= Math.max(box.top, deck.top) &&
      y < Math.min(box.bottom, deck.bottom) &&
      x >= deck.left &&
      x < deck.right
    )
      return { collapsedHeader: spaceId, target: { spaceId, zone: 'pinned' } }
  }
  const node = el?.closest<HTMLElement>('[data-item]')
  const id = node?.dataset.item
  const folder = drag.ids.some((id) => state.data.items[id]?.kind === 'folder')
  const favorites = profile.favorites
  const holder = document.querySelector<HTMLElement>('.favorites')
  const sidebar = holder?.getBoundingClientRect()
  const source = drag.ids[0] ?? ''
  const fromFavorite = favorites.includes(source)
  if (
    sidebar &&
    !folder &&
    (drag.external || drag.ids.length === 1) &&
    state.options.mode !== 'blank' &&
    x >= sidebar.x - 8 &&
    x <= sidebar.right + 8 &&
    y >= sidebar.y - 6 &&
    y <= sidebar.bottom + (!favorites.length && sidebar.height === 0 ? 39 : 5)
  ) {
    const count = favorites.length + (fromFavorite ? 0 : 1)
    if (count > MAX_FAVORITES) return {}
    const grid = favoriteGrid(sidebar.width + 16, count)
    const slot = grid.slot(x - sidebar.x, y - sidebar.y)
    const { index } = favoriteDrop(favorites, source, slot)
    return { slot, target: { spaceId, zone: 'favorites', index } }
  }
  if (node && id && excluded.has(id)) return {}
  const origin = tabById(state.data, source)
  if (node && id && state.data.items[id]) {
    const item = state.data.items[id]
    const pos = locate(state.data, id, spaceId)
    if (!pos) return {}
    const box = node.getBoundingClientRect()
    const fx = (x - box.left) / box.width
    const fy = (y - box.top) / box.height
    if (pos.zone === 'favorites' || (folder && pos.zone === 'today')) return {}
    if (fy > 0.24 && fy < 0.76) {
      if (item.kind === 'folder')
        return { over: id, target: { spaceId, zone: 'pinned', folderId: id, index: 0 } }
      if (
        !drag.external &&
        origin &&
        drag.ids.length === 1 &&
        locate(state.data, source, spaceId)?.spaceId === spaceId
      ) {
        const proposal = rowDrop(item, origin.pages.length, fx < 0.5)
        if (proposal) {
          if (ready === id) return { over: id, split: proposal }
          return { over: id, holding: id, target: { ...pos, index: pos.index! + (fy > 0.5 ? 1 : 0) } }
        }
      }
    }
    return { over: id, target: { ...pos, index: pos.index! + (fy > 0.5 ? 1 : 0) } }
  }
  if (folder && el?.closest('.today,.new-tab,.today-group')) return {}
  const heading = el?.closest<HTMLElement>('.today-group')
  if (heading?.dataset.first) {
    const over = heading.dataset.first
    const pos = locate(state.data, over, spaceId)
    if (pos?.zone === 'today') return { over, target: pos }
  }
  if (el?.closest('.favorites,.url-wrap')) return {}
  if (el?.closest('.space-heading,.pinned,.rule')) return { target: { spaceId, zone: 'pinned' } }
  if (!folder && el?.closest('.today,.space-scroll,.new-tab,.space-list'))
    return {
      target: { spaceId, zone: 'today', index: el?.closest('.new-tab') ? 0 : space.today.length },
    }
  const panes = el?.closest('.panes')
  if (panes && tab && origin && drag.ids.length === 1 && !state.peek && !state.mediaFullscreen) {
    if (locate(state.data, source, spaceId)?.spaceId !== spaceId) return {}
    // Keep the browser's split targets at the edges. Drop in the body
    // of an Easel to add a card without moving or unloading its source.
    if (origin.id !== tab.id && origin.pages.length === 1 && webURL(origin.pages[0].url)) {
      for (const board of panes.querySelectorAll<HTMLElement>(
        '.page-frame.visible .easel-editor[data-easel-id]',
      )) {
        const area = (tab.pages.length === 1 ? panes : board).getBoundingClientRect()
        if (x > area.left + 40 && x < area.right - 40 && y > area.top + 40 && y < area.bottom - 40)
          return { easel: board.dataset.easelId }
      }
    }
    // The Profile switch covers window-edge splits. Sidebar moves,
    // combining two rows and dropping a card on an Easel are independent.
    if (profile.splitViewDragAndDrop === false) return {}
    let target = tab
    if (source === tab.id) {
      const ids = tabsIn(state.data, space)
      const prior = state.mru.find(
        (id) => id !== source && ids.includes(id) && !tabById(state.data, id)?.sleeping,
      )
      const fallback = tabById(state.data, prior)
      if (!fallback || !fallback.pages.every((p) => p.url.startsWith('arc://') || state.awake[p.id]))
        return {}
      target = fallback
    }
    const rect = panes.getBoundingClientRect()
    const split = paneDrop(
      target,
      origin.pages.length,
      rect,
      x - rect.left,
      y - rect.top,
      state.drag?.split,
    )
    return {
      split,
      splitCard: split && splitDragSize(rect, split.axis, target.pages.length + split.count),
    }
  }
  return {}
}

const externalIds = new Set<ID>()
export function externalTarget(x: number, y: number, source?: ID): Drag {
  // The actual drag image and its cursor offset belong to the system.
  // An incoming link offers an insertion line even after a long hold.
  const drag: Drag = { x, y, dx: 0, dy: 0, ids: source ? [source] : [], external: true }
  return Object.assign(drag, targetAt(drag, x, y, externalIds))
}

export function dragScroll(position: (x: number, y: number) => void) {
  let scrollFrame = 0
  let previousTime = 0
  // Keep the target under a stationary pointer. Stop at the list
  // boundary so a drop onto Favorites or the dock does not scroll it.
  function speed(box: Element, x: number, y: number) {
    const rect = box.getBoundingClientRect()
    if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) return 0
    const band = 24
    const top = y - rect.top
    const bottom = rect.bottom - y
    if (top < band && box.scrollTop > 0) return -((band - top) / band)
    if (bottom < band && box.scrollTop + box.clientHeight < box.scrollHeight)
      return (band - bottom) / band
    return 0
  }
  function advance(time: number) {
    const drag = get().drag
    const box = document.querySelector('.space-page.outgoing .space-scroll')
    scrollFrame = 0
    if (!drag || !box) return
    const rate = speed(box, drag.x, drag.y)
    if (!rate) return
    const distance = Math.max(1, Math.min(32, Math.max(0, time - previousTime)) * 0.7 * Math.abs(rate))
    box.scrollBy(0, Math.sign(rate) * distance)
    position(drag.x, drag.y)
    previousTime = time
  }
  function track(x: number, y: number) {
    const box = document.querySelector('.space-page.outgoing .space-scroll')
    const scrolling = !!(box && speed(box, x, y))
    if (scrolling && !scrollFrame) {
      previousTime = performance.now()
      scrollFrame = requestAnimationFrame(advance)
    } else if (!scrolling && scrollFrame) {
      cancelAnimationFrame(scrollFrame)
      scrollFrame = 0
    }
    return scrolling
  }
  return {
    track,
    stop() {
      cancelAnimationFrame(scrollFrame)
      scrollFrame = 0
    },
  }
}

// Share the clock between tab lifts, link drops and Finder.
// Keep the two hover delays distinct even if a pointer slides from the
// sidebar edge to the icon for the same Space.
export function dragTravel(visit: (active: Drag, spaceId: ID, icon: boolean) => void) {
  let timer = 0
  let edge = 0
  let destination: ID | undefined
  function stop() {
    clearTimeout(timer)
    destination = undefined
    edge = 0
  }
  function track(drag: Drag, sidebar: HTMLElement, scrolling: boolean) {
    const { data, spaceId, options } = get()
    if (options.mode !== 'browser') return stop()
    const index = data.spaces.findIndex((s) => s.id === spaceId)
    const box = sidebar.getBoundingClientRect()
    const step =
      scrolling ||
      drag.easel ||
      drag.collapsedHeader ||
      drag.split ||
      drag.slot !== undefined ||
      drag.y < box.top + 42 ||
      drag.y > box.bottom - 50
        ? 0
        : dragSpaceDirection(drag.x, box.left, box.right, index, data.spaces.length)
    const dot = drag.target?.spaceId
    const next = step ? data.spaces[index + step]?.id : dot !== spaceId ? dot : undefined
    // Holding on one edge never runs through several Spaces.
    if (step === edge && (step || next === destination)) return
    clearTimeout(timer)
    edge = step
    destination = next
    if (!next) return
    timer = window.setTimeout(
      () => {
        const now = get()
        if (
          now.spaceId !== spaceId ||
          !now.drag ||
          now.drag.external !== drag.external ||
          !sidebar.isConnected ||
          !now.data.spaces.some((space) => space.id === next)
        )
          return
        visit(now.drag, next, !step)
        pulse('reorder')
      },
      step ? edgeHoldTime : spaceIconHoldTime,
    )
  }
  return { track, stop }
}

export function beginDrag(e: ReactPointer<HTMLElement>, id: ID) {
  if (
    e.button !== 0 ||
    get().editing ||
    (e.target as Element).closest('input,.row-action,.row-close,.tab-speaker,.return-pin')
  )
    return
  const rect = e.currentTarget.getBoundingClientRect()
  const startX = e.clientX,
    startY = e.clientY
  const state = get()
  const ids = state.multi.includes(id) ? [...state.multi] : [id]
  const excluded = new Set(selectionContents(state.data, ids))
  const original = current(state).tab?.id
  const pickUp =
    ids.length === 1 &&
    state.data.items[id]?.kind === 'tab' &&
    original !== id &&
    !current(state).tab?.pages.some((p) => p.url.startsWith('arc://easel/')) &&
    locate(state.data, id, state.spaceId)?.zone !== 'favorites' &&
    !e.altKey &&
    !e.metaKey &&
    !e.ctrlKey &&
    !e.shiftKey
  const base = {
    ids,
    dx: startX - rect.x,
    dy: startY - rect.y,
    tileWidth: e.currentTarget.classList.contains('favorite') ? rect.width : undefined,
    rowWidth: rect.width,
  }
  let started = false
  let pointer = e.currentTarget
  const side = pointer.closest<HTMLElement>('.sidebar')
  const pointerId = e.pointerId
  let holding: ID | undefined
  let ready: ID | undefined
  let holdTimer = 0
  let offered: string | undefined
  const scroll = dragScroll(position)
  let traveled = false
  let returnSpace = state.spaceId
  const mayTravel = ids.every((id) => state.data.items[id]?.kind === 'tab')
  let previewing = false
  const mayTransfer =
    ['browser', 'blank'].includes(state.options.mode) &&
    ids.every((id) => state.data.items[id]?.kind === 'tab')
  function inside(e: PointerEvent) {
    return e.clientX >= 0 && e.clientY >= 0 && e.clientX < innerWidth && e.clientY < innerHeight
  }
  function preview(e?: PointerEvent) {
    if (!mayTransfer) return
    const away = e && !inside(e)
    if (!away && !previewing) return
    previewing = !!away
    void request(
      'tabDrag',
      away
        ? {
            grab: { dx: base.dx, dy: base.dy, rowWidth: base.rowWidth, tileWidth: base.tileWidth },
            point: { x: e.screenX, y: e.screenY },
            count: ids.length,
            single: ids.length === 1 ? ids[0] : undefined,
          }
        : null,
    ).catch(notifyError)
  }
  const travel = dragTravel((active, destination, icon) => {
    if (!side) return
    // The row will unmount when the next Space slides in. Keep the
    // stable sidebar as the pointer owner until drop or cancellation.
    if (pointer.hasPointerCapture(pointerId)) {
      side.setPointerCapture(pointerId)
      pointer = side
    }
    traveled = true
    if (icon) returnSpace = destination
    clearTimeout(holdTimer)
    ready = holding = undefined
    update((s) => {
      if (!s.drag) return
      s.drag = {
        ...base,
        x: active.x,
        y: active.y,
        target: { zone: icon ? 'pinned' : 'today', spaceId: destination },
      }
    })
    focusSpace(destination, 'drag')
  })
  function position(x: number, y: number) {
    const scrolling = scroll.track(x, y)
    const drag: Drag = { ...base, x, y }
    Object.assign(drag, targetAt(drag, x, y, excluded, scrolling ? undefined : ready))
    if (side && mayTravel) travel.track(drag, side, scrolling)
    const next = offeredSlot(drag)
    if (next && next !== offered) pulse('reorder')
    offered = next
    const center = scrolling
      ? undefined
      : (drag.holding ?? (drag.split?.surface === 'row' ? drag.over : undefined))
    if (holding !== center) {
      clearTimeout(holdTimer)
      holding = center
      ready = undefined
      if (center)
        holdTimer = window.setTimeout(() => {
          const last = get().drag
          if (!last || last.holding !== center) return
          ready = center
          position(last.x, last.y)
        }, rowSplitDelay)
    }
    update((s) => {
      s.drag = drag
    })
  }
  function move(ev: PointerEvent) {
    // The window server may send a stationary hover after a native
    // surface changes. It doesn't belong to the active drag.
    if (ev.pointerId !== pointerId || !(ev.buttons & 1)) return
    if (!started) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return
      started = true
      releasePress()
      pointer.setPointerCapture?.(pointerId)
      document.body.classList.add('grabbing')
      if (pickUp && current().tab?.id !== id)
        update((s) => {
          selectTab(s.data, id, s.spaceId)
          selectInWindow(s, id)
        })
    }
    preview(ev)
    position(ev.clientX, ev.clientY)
  }
  function escape(event: KeyboardEvent) {
    if (started && event.key === 'Escape') {
      event.preventDefault()
      event.stopImmediatePropagation()
      done()
    }
  }
  function cancel() {
    done()
  }
  function done(ev?: PointerEvent) {
    if (ev && ev.pointerId !== pointerId) return
    scroll.stop()
    travel.stop()
    clearTimeout(holdTimer)
    window.removeEventListener('keydown', escape, true)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', done)
    window.removeEventListener('pointercancel', done)
    if (!started) return
    document.body.classList.remove('grabbing')
    if (ev?.type !== 'pointercancel') suppressDragClick(pointerId)
    const drag = get().drag
    update((s) => {
      s.drag = undefined
    })
    if (pointer.hasPointerCapture(pointerId)) pointer.releasePointerCapture(pointerId)
    if (!drag || !ev || ev.type === 'pointercancel') {
      preview()
      if (traveled && get().spaceId !== returnSpace) focusSpace(returnSpace, 'drag')
      // Escape abandons the lift. A dock choice sticks, so restore the
      // source's selection without dragging focus back to its Space.
      if (pickUp && get().selected[state.spaceId] === id)
        update((s) => {
          const source = s.data.spaces.find((space) => space.id === state.spaceId)
          if (!source || (original && !tabInSpace(s.data, source, original))) return
          if (source.activeId === id) source.activeId = original ?? null
          s.selected[source.id] = original ?? null
        })
      return
    }
    if (!inside(ev) && mayTransfer) {
      void request('transferTabs', {
        ids,
        active: current().tab?.id,
        point: { x: ev.screenX, y: ev.screenY },
      }).catch(notifyError)
      return
    }
    preview()
    if (get().options.mode === 'blank' && drag.target && drag.target.zone !== 'today') return
    if (drag.easel) {
      const origin = tabById(get().data, ids[0])
      const url = origin?.pages[0]?.url
      const board = Array.from(
        document.querySelectorAll<HTMLElement>('.page-frame.visible .easel-editor'),
      ).find((el) => el.dataset.easelId === drag.easel)
      if (board && url && webURL(url))
        board.dispatchEvent(
          new CustomEvent('arc:easel-drop', {
            detail: { clientX: ev.clientX, clientY: ev.clientY, url },
          }),
        )
    } else if (drag.split) {
      const placement =
        drag.split.surface === 'row' && ev.altKey ? { ...drag.split, copy: true } : drag.split
      joinTabs(drag.split.tabId, ids[0], drag.split.axis, drag.split.index === 0, placement)
    } else if (drag.target) {
      if (ev.altKey) {
        const target = drag.target
        const copies = new Map<ID, ID>()
        organize('Duplicate Items', (s) => {
          copies.clear()
          const roots = selectionRoots(s.data, ids)
          if (target.index !== undefined || target.zone === 'today') roots.reverse()
          for (const item of roots) {
            const child = target.folderId
            if (child && descendants(s.data, [item]).includes(child)) continue
            const copy = duplicate(s.data, item, target)
            if (copy) {
              copies.set(item, copy)
              if (!drag.collapsedHeader) revealItem(s, copy, target.spaceId)
            }
          }
        })
        for (const [item, copy] of copies) copyNavigation(item, copy)
      } else {
        const follow =
          traveled && drag.target.spaceId === get().spaceId && state.spaceId !== get().spaceId
        void moveTo(ids, drag.target, follow, !drag.target.folderId && !drag.collapsedHeader)
      }
    }
  }
  window.addEventListener('keydown', escape, true)
  window.addEventListener('blur', cancel)
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', done)
  window.addEventListener('pointercancel', done)
}

export function indicator(id: ID, drag: BrowserState['drag']) {
  if (!drag) return ''
  if (drag.ids.includes(id)) return 'drag-source'
  if (drag.over !== id) return ''
  if (drag.holding) return 'drop-hold'
  if (drag.split) return drag.split.index === 0 ? 'drop-left' : 'drop-right'
  if (drag.target?.folderId === id) return 'drop-into'
  const pos = locate(get().data, id, get().spaceId)
  if (!pos) return ''
  return pos.index === drag.target?.index ? 'drop-before' : 'drop-after'
}
