import { pulse } from '../common/haptics'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { ID, Space } from '../../shared/types'
import { focusSpace } from '../browser/navigation'
import { SymbolMark } from '../common/SymbolMark'
import { openSpaceMenu } from '../spaces/menu'
import { moveSpaceAt } from '../spaces/Spaces'
import { get, present, useUI } from '../store'
import { DownloadDock } from './Downloads'
import type { PageJourney } from './paging'

interface Press {
  id: ID
  pointer: number
  index: number
  left: number
  top: number
  element: HTMLButtonElement
  originX: number
  originY: number
  x: number
  y: number
  dragging: boolean
  target: number
}
const pitch = 34

function Glyph({ space }: { space: Space }) {
  return space.icon ? <SymbolMark icon={space.icon} /> : <i />
}

function SpaceRail({ journey }: { journey?: PageJourney }) {
  const s = useUI()
  const spaces = s.data.spaces
  const root = useRef<HTMLDivElement>(null)
  const press = useRef<Press | undefined>(undefined)
  const suppressClick = useRef(false)
  const [drag, setDrag] = useState<Press>()
  const incoming = journey?.kind === 'space' ? journey.id : undefined
  const grabbed = drag && spaces.find((space) => space.id === drag.id)
  const held = grabbed?.id
  function begin(event: PointerEvent<HTMLButtonElement>, space: Space, index: number) {
    if (event.button !== 0 || !event.isPrimary || get().drag) return
    suppressClick.current = false
    const element = event.currentTarget
    const rect = element.getBoundingClientRect()
    element.setPointerCapture(event.pointerId)
    press.current = {
      id: space.id,
      pointer: event.pointerId,
      index,
      element,
      left: rect.left,
      top: rect.top,
      originX: event.clientX,
      originY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
      target: index,
    }
  }
  function propose(p: Press) {
    const rail = root.current
    if (!rail) return
    const left = rail.getBoundingClientRect().left - rail.scrollLeft
    const count = rail.children.length
    const proposed = Math.min(count - 1, Math.max(0, Math.floor((p.x - left) / pitch)))
    if (p.target !== proposed) pulse('reorder')
    p.target = proposed
    setDrag({ ...p })
  }
  function move(event: PointerEvent) {
    const p = press.current
    if (!p || p.pointer !== event.pointerId) return
    p.x = event.clientX
    p.y = event.clientY
    if (!p.dragging && Math.hypot(p.x - p.originX, p.y - p.originY) < 4) return
    p.dragging = true
    suppressClick.current = true
    propose(p)
  }
  function cancel() {
    const p = press.current
    if (!p) return
    press.current = undefined
    suppressClick.current = true
    if (p.element.hasPointerCapture(p.pointer)) p.element.releasePointerCapture(p.pointer)
    setDrag(undefined)
  }
  function end(event: PointerEvent) {
    const p = press.current
    if (!p || p.pointer !== event.pointerId) return
    const over = p.element.getBoundingClientRect()
    if (!p.dragging) {
      suppressClick.current =
        event.clientX < over.left ||
        event.clientX >= over.right ||
        event.clientY < over.top ||
        event.clientY >= over.bottom
      press.current = undefined
      return
    }
    const rail = root.current!.getBoundingClientRect()
    const inside =
      event.clientY >= rail.top - 18 &&
      event.clientY <= rail.bottom + 18 &&
      event.clientX >= rail.left - 12 &&
      event.clientX <= rail.right + 12
    const target = inside ? p.target : p.index
    const dx = event.clientX - p.originX + p.left - over.left - (target - p.index) * pitch
    const dy = event.clientY - p.originY + p.top - over.top
    cancel()
    if (target !== p.index) moveSpaceAt(p.id, target)
    if (get().data.settings.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      p.element.animate(
        [{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'translate(0,0)' }],
        { duration: 175, easing: 'cubic-bezier(.19,.81,.21,1)' },
      )
    }
  }
  useLayoutEffect(() => {
    const rail = root.current
    const selected = rail?.querySelector<HTMLElement>('.space-dot.current')
    if (!rail || !selected || held) return
    function scrollIntoView() {
      const rect = selected!.getBoundingClientRect()
      const frame = rail!.getBoundingClientRect()
      if (rect.left < frame.left) rail!.scrollLeft += rect.left - frame.left
      else if (rect.right > frame.right) rail!.scrollLeft += rect.right - frame.right
    }
    const observer = new ResizeObserver(scrollIntoView)
    observer.observe(rail)
    scrollIntoView()
    return () => observer.disconnect()
  }, [s.spaceId, spaces.length, held])
  useEffect(() => {
    if (!held) return
    const rail = root.current!
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }
    }
    // Auto-scroll the collection while the pointer is held at either edge.
    let frame = 0
    function scroll() {
      const p = press.current
      if (!p) return
      const rect = rail.getBoundingClientRect()
      const offset = rail.scrollLeft
      if (p.x < rect.left + 11) rail.scrollLeft -= 4
      else if (p.x > rect.right - 11) rail.scrollLeft += 4
      if (offset !== rail.scrollLeft) propose(p)
      frame = requestAnimationFrame(scroll)
    }
    scroll()
    window.addEventListener('keydown', esc, true)
    window.addEventListener('blur', cancel)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', esc, true)
      window.removeEventListener('blur', cancel)
    }
  }, [held])
  function shift(i: number) {
    if (!drag || i === drag.index) return 0
    if (i >= drag.target && i < drag.index) return pitch
    if (i <= drag.target && i > drag.index) return -pitch
    return 0
  }
  return (
    <>
      <div
        ref={root}
        className={'space-dots' + (drag ? ' dragging-space' : '') + (incoming ? ' switching' : '')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        {spaces.map((space, i) => (
          <button
            key={space.id}
            aria-label={'Switch to ' + space.name}
            aria-pressed={space.id === s.spaceId}
            data-space={space.id}
            className={[
              'space-dot',
              space.id === s.spaceId ? 'current' : '',
              incoming === space.id ? 'incoming' : '',
              held === space.id ? 'lifted' : '',
              s.drag?.target?.spaceId === space.id && s.spaceId !== space.id ? 'drag-over' : '',
            ].join(' ')}
            style={drag ? { translate: shift(i) + 'px 0' } : undefined}
            onPointerDown={(e) => begin(e, space, i)}
            onClick={(e) => {
              if (!suppressClick.current || e.detail === 0) focusSpace(space.id)
            }}
            onKeyDown={(e) => {
              if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey)
                return
              e.preventDefault()
              const dest = i + (e.key === 'ArrowLeft' ? -1 : 1)
              if (e.shiftKey) moveSpaceAt(space.id, dest)
              else (root.current?.children[dest] as HTMLElement | undefined)?.focus()
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              cancel()
              void openSpaceMenu(space.id, 'dock', e.currentTarget)
            }}
          >
            <Glyph space={space} />
          </button>
        ))}
      </div>
      {drag &&
        grabbed &&
        createPortal(
          <div
            className="space-dot floating-space"
            aria-hidden
            style={{ left: drag.left + drag.x - drag.originX, top: drag.top + drag.y - drag.originY }}
          >
            <Glyph space={grabbed} />
          </div>,
          document.querySelector('.app')!,
        )}
    </>
  )
}

export function Dock({ journey }: { journey?: PageJourney }) {
  const s = useUI()
  const blank = s.options.mode === 'blank'
  return (
    <div className="sidebar-footer">
      <DownloadDock />
      {!blank && <SpaceRail journey={journey} />}
      <button
        type="button"
        aria-label="Create"
        aria-haspopup="menu"
        aria-expanded={s.panel?.kind === 'plus'}
        disabled={blank}
        className={'icon-btn plus-btn' + (s.panel?.kind === 'plus' ? ' opened' : '')}
        onClick={(e) => present({ kind: 'plus' }, e.currentTarget)}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M7 1v12M1 7h12" />
        </svg>
      </button>
    </div>
  )
}
