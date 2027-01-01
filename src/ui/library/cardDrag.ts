import type { PointerEvent as ReactPointer } from 'react'
import type { ID, Position } from '../../shared/types'
import { descendants, listAt, locate } from '../../shared/workspace'
import { moveTo } from '../browser/navigation'
import { pulse } from '../common/haptics'
import { suppressDragClick } from '../common/suppressDragClick'
import { liftSpace } from './cardOrder'
import { get, notifyError } from '../store'

type Proposal = {
  node: HTMLElement
  mark: 'before' | 'after' | 'inside' | 'left' | 'right'
  destination: Position | number
}

// The same list can occur inside an open folder. Resolve it from the row
// under the pointer, never from the currently selected Space or Profile.
function proposal(
  card: HTMLElement,
  hit: Element,
  y: number,
  entry: ID,
  excluded: Set<ID>,
): Proposal | undefined {
  const { data } = get()
  const spaceId = card.dataset.id!
  if (!data.spaces.some((s) => s.id === spaceId)) return
  const moving = data.items[entry]
  if (!moving) return
  const list = hit.closest<HTMLElement>('.manager-list')
  const row = hit.closest<HTMLElement>('.manager-item')
  const zone = list?.dataset.zone === 'today' ? 'today' : 'pinned'
  const folderId = list?.dataset.folder
  if ((zone === 'today' && moving.kind === 'folder') || (folderId && excluded.has(folderId))) return
  const position: Position = { spaceId, zone, folderId }
  const entries = listAt(data, position)
  if (!entries) return
  if (row) {
    const id = row.dataset.entry!
    const index = entries.indexOf(id)
    if (index < 0 || excluded.has(id)) return
    const box = row.getBoundingClientRect()
    const offset = (y - box.top) / box.height
    if (data.items[id]?.kind === 'folder' && offset > 0.24 && offset < 0.76) {
      return {
        node: row,
        mark: 'inside',
        destination: { spaceId, zone: 'pinned', folderId: id, index: 0 },
      }
    }
    const after = offset >= 0.5
    return {
      node: row,
      mark: after ? 'after' : 'before',
      destination: { ...position, index: index + Number(after) },
    }
  }
  if (!list) return { node: card, mark: 'inside', destination: position }
  // A gap belongs to the nearest visible insertion point. This also covers
  // the empty area after the final Today tab and an entirely empty list.
  const rows = [...list.querySelectorAll<HTMLElement>(':scope > div > .manager-item')]
  const next = rows.findIndex((r) => y < r.getBoundingClientRect().top)
  // Distant siblings may be represented by one spacer. Resolve the
  // next drawn row against the entire list, not its index in the DOM.
  const node = rows[next] ?? rows.at(-1)
  const index = next === -1 ? entries.length : entries.indexOf(node!.dataset.entry!)
  if (index < 0) return
  return {
    node: node ?? list,
    mark: !node ? 'inside' : next === -1 ? 'after' : 'before',
    destination: { ...position, index },
  }
}

function lift(source: HTMLElement, card: HTMLElement) {
  const box = source.getBoundingClientRect()
  const copy = source.cloneNode(true) as HTMLElement
  copy.inert = true
  copy.setAttribute('aria-hidden', 'true')
  copy.removeAttribute('id')
  for (const node of copy.querySelectorAll('[id]')) node.removeAttribute('id')
  copy.classList.add('manager-lift')
  copy.style.cssText = card.style.cssText
  copy.dataset.lightInk = card.dataset.lightInk
  Object.assign(copy.style, {
    width: box.width + 'px',
    height: box.height + 'px',
    left: box.left + 'px',
    top: box.top + 'px',
  })
  card.closest('.app')!.append(copy)
  const body = copy.querySelector<HTMLElement>('.manager-body')
  if (body) body.scrollTop = card.querySelector('.manager-body')!.scrollTop
  source.dataset.lifted = ''
  return copy
}

function speed(position: number, start: number, end: number) {
  if (position < start || position > end) return 0
  return Math.max(0, 34 - (end - position)) - Math.max(0, 34 - (position - start))
}

// Keep the gesture in this window. A file, website or other application
// cannot supply a serialized sidebar item or choose a destination.
export function beginCardDrag(e: ReactPointer<HTMLButtonElement>, entry?: ID) {
  if (e.button !== 0 || !e.isPrimary || get().library !== 'spaces') return
  const card = e.currentTarget.closest<HTMLElement>('.manager-card')!
  const deck = card.closest<HTMLElement>('.manager')!
  const source = entry ? e.currentTarget : card
  const from = card.dataset.id!
  const excluded = new Set(entry ? descendants(get().data, [entry]) : [])
  const { pointerId, clientX: startX, clientY: startY } = e
  const controller = new AbortController()
  const listen = { signal: controller.signal, capture: true }
  let x = startX,
    y = startY
  let preview: HTMLElement | undefined
  let order: ReturnType<typeof liftSpace> | undefined
  let target: Proposal | undefined
  let frame = 0
  let last = 0

  function mark(next?: Proposal) {
    if (target?.node !== next?.node || target?.mark !== next?.mark) {
      if (target) delete target.node.dataset.drop
      if (next) {
        next.node.dataset.drop = next.mark
        pulse('reorder')
      }
    }
    target = next
  }
  function tick(now: number) {
    frame = 0
    if (!source.isConnected || get().library !== 'spaces') return finish()
    if (order && !order.valid()) return finish()
    const hit = entry && document.elementFromPoint(x, y)
    const over = hit && hit.closest<HTMLElement>('.manager-card')
    mark(
      entry && hit && over && deck.contains(over)
        ? proposal(over, hit, y, entry, excluded)
        : order?.propose(x, y),
    )
    if (!now) return
    const rect = deck.getBoundingClientRect()
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return
    const dt = Math.min(32, Math.max(1, now - last)) / 40
    last = now
    const left = deck.scrollLeft
    deck.scrollLeft += speed(x, rect.left, rect.right) * dt
    let scrolled = left !== deck.scrollLeft
    const body = over && over.querySelector<HTMLElement>('.manager-body')
    if (body) {
      const area = body.getBoundingClientRect()
      const top = body.scrollTop
      body.scrollTop += speed(y, area.top, area.bottom) * dt
      scrolled ||= top !== body.scrollTop
    }
    if (scrolled) frame = requestAnimationFrame(tick)
  }
  function move(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return
    x = ev.clientX
    y = ev.clientY
    if (!preview) {
      if (Math.hypot(x - startX, y - startY) < 4) return
      if (!source.isConnected || get().library !== 'spaces') return finish()
      source.setPointerCapture(pointerId)
      if (!entry) order = liftSpace(deck, card)
      preview = lift(source, card)
      if (order) {
        const rect = card.getBoundingClientRect()
        preview.style.transformOrigin = startX - rect.left + 'px ' + (startY - rect.top) + 'px'
      }
      deck.classList.add('lifting')
    }
    ev.preventDefault()
    const outside = x < 0 || y < 0 || x >= innerWidth || y >= innerHeight
    const scale = outside && order ? order.scale : 1
    preview.style.transform =
      'translate3d(' + (x - startX) + 'px,' + (y - startY) + 'px,0) scale(' + scale + ')'
    if (!frame) frame = requestAnimationFrame(tick)
  }
  function finish() {
    done(false)
  }
  function done(commit: boolean) {
    if (controller.signal.aborted) return
    controller.abort()
    cancelAnimationFrame(frame)
    mark()
    if (preview) {
      suppressDragClick(pointerId)
      if (source.hasPointerCapture(pointerId)) source.releasePointerCapture(pointerId)
      delete source.dataset.lifted
      order?.finish(preview, commit)
      deck.classList.remove('lifting')
      preview.remove()
    }
  }
  function release(ev: PointerEvent) {
    if (ev.pointerId !== pointerId) return
    if (!preview) return finish()
    x = ev.clientX
    y = ev.clientY
    cancelAnimationFrame(frame)
    tick(0)
    const destination = target?.destination
    if (controller.signal.aborted) return
    done(typeof destination === 'number')
    if (
      destination &&
      typeof destination !== 'number' &&
      entry &&
      locate(get().data, entry, from)?.spaceId === from
    )
      void moveTo([entry], destination, false, !destination.folderId).catch(notifyError)
  }
  window.addEventListener(
    'keydown',
    (key) => {
      if (key.key !== 'Escape') return
      if (preview) {
        key.preventDefault()
        key.stopImmediatePropagation()
      }
      finish()
    },
    listen,
  )
  source.addEventListener('lostpointercapture', finish, listen)
  window.addEventListener('pointermove', move, listen)
  window.addEventListener('pointerup', release, listen)
  window.addEventListener('pointercancel', finish, listen)
  window.addEventListener('blur', finish, { signal: controller.signal })
  window.addEventListener('resize', finish, listen)
}
