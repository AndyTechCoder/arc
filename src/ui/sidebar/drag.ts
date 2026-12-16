import type { PointerEvent as ReactPointer } from 'react'
import type { ID } from '../../shared/types'
import { favoriteGrid, favoriteDrop } from '../../shared/sidebar'
import { descendants, duplicate, locate, MAX_FAVORITES } from '../../shared/workspace'
import { current, get, organize, update, request, notifyError, type BrowserState } from '../store'
import { joinTabs, moveTo, copyNavigation, revealItem } from '../browser/navigation'

type Drag = NonNullable<BrowserState['drag']>
function targetAt(drag: Drag, x: number, y: number): Partial<Drag> {
  const el = document.elementFromPoint(x, y)
  const state = get()
  const { tab, space, profile } = current(state)
  const spaceId = space.id
  const spaceButton = el?.closest<HTMLElement>('[data-space]')
  if (spaceButton?.dataset.space)
    return { target: { spaceId: spaceButton.dataset.space, zone: 'pinned' } }
  const node = el?.closest<HTMLElement>('[data-item]')
  const id = node?.dataset.item
  const folder = drag.ids.some((id) => state.data.items[id]?.kind === 'folder')
  const favorites = profile.favorites
  const holder = document.querySelector<HTMLElement>('.favorites')
  const sidebar = holder?.getBoundingClientRect()
  const source = drag.ids[0]
  const fromFavorite = favorites.includes(source)
  if (
    sidebar &&
    !folder &&
    drag.ids.length === 1 &&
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
  if (node && id && !drag.ids.includes(id) && state.data.items[id]) {
    const item = state.data.items[id]
    const pos = locate(state.data, id, spaceId)
    if (!pos) return {}
    const box = node.getBoundingClientRect()
    const fx = (x - box.left) / box.width
    const fy = (y - box.top) / box.height
    if (pos.zone === 'favorites') return {}
    if (fy > 0.24 && fy < 0.76) {
      if (item.kind === 'folder') return { over: id, target: { spaceId, zone: 'pinned', folderId: id } }
      if (!folder && drag.ids.length === 1 && fx > 0.1) {
        return { over: id, split: { tabId: id, axis: 'horizontal', before: fx < 0.5 } }
      }
    }
    return { over: id, target: { ...pos, index: pos.index! + (fy > 0.5 ? 1 : 0) } }
  }
  if (el?.closest('.favorites,.url-wrap')) return {}
  if (el?.closest('.space-heading,.pinned,.rule')) return { target: { spaceId, zone: 'pinned' } }
  if (el?.closest('.today,.space-scroll,.new-tab,.space-list'))
    return {
      target: { spaceId, zone: 'today', index: el?.closest('.new-tab') ? 0 : space.today.length },
    }
  const panes = el?.closest('.panes')
  if (panes && tab && !folder && drag.ids.length === 1 && drag.ids[0] !== tab.id) {
    const rect = panes.getBoundingClientRect()
    const px = (x - rect.x) / rect.width
    const py = (y - rect.y) / rect.height
    const vertical = Math.min(py, 1 - py) < 0.27 && Math.min(px, 1 - px) > 0.2
    return {
      split: {
        axis: vertical ? 'vertical' : 'horizontal',
        before: (vertical ? py : px) < 0.5,
        tabId: tab.id,
      },
    }
  }
  return {}
}

export function beginDrag(e: ReactPointer<HTMLElement>, id: ID) {
  if (e.button !== 0 || get().editing || (e.target as Element).closest('input,.row-action,.row-close'))
    return
  const rect = e.currentTarget.getBoundingClientRect()
  const startX = e.clientX,
    startY = e.clientY
  const state = get()
  const ids = state.multi.includes(id) ? [...state.multi] : [id]
  const base = {
    ids,
    dx: startX - rect.x,
    dy: startY - rect.y,
    tileWidth: e.currentTarget.classList.contains('favorite') ? rect.width : undefined,
  }
  let started = false
  const pointer = e.currentTarget
  const pointerId = e.pointerId
  function move(ev: PointerEvent) {
    if (!started) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 5) return
      started = true
      pointer.setPointerCapture?.(pointerId)
      document.body.classList.add('grabbing')
    }
    const drag: Drag = { ...base, x: ev.clientX, y: ev.clientY }
    const box = document.querySelector('.space-scroll')
    if (box) {
      const r = box.getBoundingClientRect()
      if (ev.clientX < r.right) {
        if (ev.clientY < r.top + 22) box.scrollBy(0, -10)
        if (ev.clientY > r.bottom - 22) box.scrollBy(0, 10)
      }
    }
    Object.assign(drag, targetAt(drag, drag.x, drag.y))
    update((s) => {
      s.drag = drag
    })
  }
  function done(ev: PointerEvent) {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', done)
    window.removeEventListener('pointercancel', done)
    if (!started) return
    document.body.classList.remove('grabbing')
    const prevent = (click: MouseEvent) => {
      click.preventDefault()
      click.stopImmediatePropagation()
    }
    window.addEventListener('click', prevent, { capture: true, once: true })
    window.setTimeout(() => window.removeEventListener('click', prevent, true), 30)
    const drag = get().drag
    update((s) => {
      s.drag = undefined
    })
    if (!drag || ev.type === 'pointercancel') return
    const outside =
      ev.clientX < 0 || ev.clientY < 0 || ev.clientX >= innerWidth || ev.clientY >= innerHeight
    if (
      outside &&
      ['blank', 'browser'].includes(get().options.mode) &&
      ids.every((v) => get().data.items[v]?.kind === 'tab')
    ) {
      void request('transferTabs', {
        ids,
        active: current().tab?.id,
        point: { x: ev.screenX, y: ev.screenY },
      }).catch(notifyError)
      return
    }
    if (get().options.mode === 'blank' && drag.target && drag.target.zone !== 'today') return
    if (drag.split) {
      joinTabs(drag.split.tabId, ids[0], drag.split.axis, drag.split.before)
    } else if (drag.target) {
      if (ev.altKey) {
        const target = drag.target
        const copies = new Map<ID, ID>()
        organize((s) => {
          copies.clear()
          for (const item of ids) {
            const child = target.folderId
            if (child && descendants(s.data, [item]).includes(child)) continue
            const copy = duplicate(s.data, item, target)
            if (copy) {
              copies.set(item, copy)
              revealItem(s, copy, target.spaceId)
            }
          }
        })
        for (const [item, copy] of copies) copyNavigation(item, copy)
      } else moveTo(ids, drag.target)
    }
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', done)
  window.addEventListener('pointercancel', done)
}

export function indicator(id: ID, drag: BrowserState['drag']) {
  if (!drag) return ''
  if (drag.ids.includes(id)) return 'drag-source'
  if (drag.over !== id) return ''
  if (drag.split) return drag.split.before ? 'drop-left' : 'drop-right'
  if (drag.target?.folderId === id) return 'drop-into'
  const pos = locate(get().data, id, get().spaceId)
  if (!pos) return ''
  return pos.index === drag.target?.index ? 'drop-before' : 'drop-after'
}
