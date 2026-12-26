import { pulse } from '../common/haptics'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { spaceDock } from '../../shared/sidebar'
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

function Glyph({ space }: { space: Space }) {
  return space.icon ? <SymbolMark icon={space.icon} size={14} /> : <i />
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
  const [windowWidth, resize] = useState(innerWidth)
  const [pointed, point] = useState<ID>()
  const opened = useRef(s.spaceId)
  const followSelection = useRef(false)
  useEffect(() => {
    const resized = () => resize(innerWidth)
    window.addEventListener('resize', resized)
    return () => window.removeEventListener('resize', resized)
  }, [])
  const dock = spaceDock(Math.min(windowWidth / 2, s.layout.sidebarWidth), spaces.length)
  const preview = held ?? s.drag?.target?.spaceId ?? pointed
  const expanded =
    !incoming && preview && spaces.some((space) => space.id === preview) ? preview : s.spaceId
  const layout = {
    '--cell-wide': dock.wide + 'px',
    '--cell-rest': dock.small + 'px',
    width: dock.left(spaces.length, 0),
  } as CSSProperties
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
    // Hit the original slots throughout a drag. The translated neighbours
    // leave one wide opening, but must not move the drop boundaries.
    const proposed = dock.hit(p.x - left, p.index)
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
    point(undefined)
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
    const dx = event.clientX - p.originX + p.left - over.left - (target - p.index) * dock.small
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
    if (opened.current !== s.spaceId) {
      opened.current = s.spaceId
      followSelection.current = true
    }
    const index = spaces.findIndex((space) => space.id === s.spaceId)
    if (!followSelection.current || !rail || index < 0 || held || rail.scrollWidth <= rail.clientWidth)
      return
    // The initial strip stays at its start. After a selection Arc centers
    // a full 34-point cell even when the visible opening is only 22 points.
    // A user scrolling across the dots keeps that offset until selection
    // or the available width changes.
    const center = () => {
      rail.scrollLeft = Math.floor(index * dock.small + (34 - rail.clientWidth) / 2)
    }
    const observer = new ResizeObserver(center)
    observer.observe(rail)
    center()
    return () => observer.disconnect()
  }, [s.spaceId, spaces.length, held, dock.small, s.layout.sidebarWidth, windowWidth])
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
    if (rail.scrollWidth > rail.clientWidth) scroll()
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
    if (i >= drag.target && i < drag.index) return dock.wide
    if (i <= drag.target && i > drag.index) return -dock.wide
    return 0
  }
  return (
    <>
      <div
        ref={root}
        className={
          'space-dots' +
          (dock.squeezed ? ' squeezed' : '') +
          (dock.overflow ? ' overflowing' : '') +
          (drag ? ' dragging-space' : '') +
          (incoming ? ' switching' : '')
        }
        style={layout}
        onScroll={(e) => {
          if (!e.currentTarget.querySelector('.space-dot:focus-visible')) point(undefined)
        }}
        onPointerLeave={() => point(undefined)}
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
              expanded === space.id ? 'expanded' : '',
              held === space.id ? 'lifted' : '',
              s.drag?.target?.spaceId === space.id && s.spaceId !== space.id ? 'drag-over' : '',
            ].join(' ')}
            style={drag ? { translate: shift(i) + 'px 0' } : undefined}
            onPointerMove={() => {
              if (!held && pointed !== space.id) point(space.id)
            }}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) point(space.id)
            }}
            onBlur={() => point(undefined)}
            onPointerDown={(e) => begin(e, space, i)}
            onClick={(e) => {
              if (!suppressClick.current || e.detail === 0) focusSpace(space.id, 'switch')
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
            {dock.squeezed ? (
              <>
                {space.icon && (
                  <span className="dock-glyph" aria-hidden>
                    <SymbolMark icon={space.icon} size={14} />
                  </span>
                )}
                <i aria-hidden />
              </>
            ) : (
              <Glyph space={space} />
            )}
          </button>
        ))}
      </div>
      {drag &&
        grabbed &&
        createPortal(
          <div
            className="space-dot floating-space"
            aria-hidden
            style={{
              width: dock.wide,
              left: drag.left + drag.x - drag.originX,
              top: drag.top + drag.y - drag.originY,
            }}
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
