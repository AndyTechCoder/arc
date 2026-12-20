import { useLayoutEffect, useRef, useState, type MouseEvent, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, SquareSlash } from 'lucide-react'
import {
  zapBounds,
  zapMenu,
  zapSlot,
  type ZapBox,
  type ZapPick,
  type ZapResponse,
  type ZapRequest,
} from '../../shared/zap'
import type { Boost } from '../../shared/types'
import { setBoostEnabled } from '../../shared/boost'
import { hostOf } from '../../shared/urls'
import { toolbarStyle } from '../browser/toolbarColor'
import { current, update, useUI } from '../store'

function done() {
  update((d) => {
    d.editingZap = false
    d.picker = false
  })
}

function changeHidden(boost: Boost, path: string, restore = false) {
  update((d) => {
    if (!d.editingZap || d.panel?.kind !== 'boost' || d.panel.id !== boost.id) return
    const item = d.data.boosts.find((b) => b.id === boost.id)
    if (!item) return
    const at = item.hidden.indexOf(path)
    if (restore && at !== -1) item.hidden.splice(at, 1)
    else if (!restore && at === -1) {
      setBoostEnabled(d.data, item.id, true)
      item.hidden.push(path)
    }
  })
}

function ZapShelf({ boost, highlight }: { boost: Boost; highlight: (v: string) => void }) {
  const [selected, select] = useState('')
  const cells = useRef<HTMLDivElement>(null)
  const toolbar = useUI((s) => current(s).page?.toolbarColor)
  const paths = boost.hidden
  const active = paths.includes(selected) ? selected : ''
  useLayoutEffect(() => {
    highlight(active)
  }, [active, highlight])
  useLayoutEffect(() => {
    const box = cells.current
    if (!box) return
    box.scrollLeft = box.scrollWidth
  }, [paths.length])
  return (
    <footer className="zap-shelf" aria-label="Zapped elements" style={toolbarStyle(toolbar)}>
      {!paths.length ? (
        <div className="zap-instruction">
          Click elements on the page to <b>Zap</b> them
        </div>
      ) : (
        <>
          <div
            className="zap-cells"
            ref={cells}
            onWheel={(event) => {
              if (!event.deltaX) event.currentTarget.scrollLeft += event.deltaY
            }}
          >
            {paths.map((path) => (
              <button
                key={path}
                aria-label={'Restore ' + path}
                aria-pressed={active === path}
                onMouseEnter={() => select(path)}
                onMouseLeave={() => select('')}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) select(path)
                }}
                onBlur={() => select('')}
                onClick={() => {
                  select('')
                  changeHidden(boost, path, true)
                }}
              >
                <SquareSlash size={14} strokeWidth={2.3} />
              </button>
            ))}
          </div>
          {active ? (
            <div className="zap-restore">
              <b>Restore</b>
              <bdi className="truncate">{active}</bdi>
            </div>
          ) : (
            <div className="zap-hint">
              <ArrowLeft size={15} />
              Click to unzap
            </div>
          )}
          <i className="spacer" />
        </>
      )}
      <button className="zap-done" onClick={done}>
        Done
      </button>
    </footer>
  )
}

function ZapPrompt({
  pick,
  index,
  choose,
  apply,
  cancel,
  area,
}: {
  pick: ZapPick
  index: number
  choose: (i: number) => void
  apply: (n: number) => void
  cancel: () => void
  area: DOMRect
}) {
  const first = useRef<HTMLButtonElement>(null)
  const groups = pick.groups,
    group = groups[index]
  const menu = zapMenu(pick.box, area.width, area.height)
  useLayoutEffect(() => {
    first.current?.focus({ preventScroll: true })
  }, [pick])
  function indexAt(e: MouseEvent<HTMLButtonElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const fraction = Math.max(0, Math.min((e.clientX - r.left) / r.width, 1))
    e.currentTarget.style.setProperty('--position', 100 * fraction + '%')
    return zapSlot(fraction, groups.length)
  }
  function key(e: KeyboardEvent<HTMLButtonElement>) {
    const next =
      e.key === 'ArrowLeft'
        ? index - 1
        : e.key === 'ArrowRight'
          ? index + 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? groups.length - 1
              : undefined
    if (next === undefined) return
    e.preventDefault()
    e.currentTarget.style.removeProperty('--position')
    choose(Math.max(0, Math.min(groups.length - 1, next)))
  }
  return createPortal(
    <div
      className="zap-prompt"
      role="dialog"
      aria-label="Zap elements"
      style={{ ...menu, left: menu.left + area.left, top: menu.top + area.top }}
    >
      <div className="zap-choices">
        <button
          ref={first}
          onMouseEnter={() => choose(0)}
          onFocus={() => choose(0)}
          onClick={() => apply(0)}
        >
          Zap this
        </button>
        <button
          className="zap-related"
          onPointerMove={(e) => choose(indexAt(e))}
          onPointerLeave={(e) => {
            e.currentTarget.style.removeProperty('--position')
            choose(0)
          }}
          onFocus={(e) => {
            if (e.currentTarget.matches(':focus-visible')) choose(Math.min(1, groups.length - 1))
          }}
          onKeyDown={key}
          onClick={(e) => apply(e.detail ? indexAt(e) : index)}
        >
          <i style={{ width: 'var(--position,' + (100 * (index + 0.5)) / groups.length + '%)' }} />
          <span>Zap all related elements</span>
        </button>
        <button onMouseEnter={() => choose(0)} onFocus={() => choose(0)} onClick={cancel}>
          Cancel
        </button>
      </div>
      <footer aria-live="polite">
        <b>{group.count}</b>
        <bdi className="truncate">{group.selector}</bdi>
      </footer>
    </div>,
    document.querySelector('.app')!,
  )
}

function Inspector({
  view,
  boost,
  picker,
  doc,
}: {
  view: Electron.WebviewTag
  boost: Boost
  picker: boolean
  doc: object
}) {
  const root = useRef<HTMLDivElement>(null)
  const point = useRef<{ x: number; y: number } | undefined>(undefined)
  const [area, setArea] = useState<DOMRect>()
  const [pick, setPick] = useState<ZapPick>()
  const [matched, show] = useState<ZapBox[]>([])
  const [index, select] = useState(0)
  const [restore, restoring] = useState('')
  const locked = useRef(false)
  const groupIndex = useRef(0)
  const send = (query: ZapRequest) => void view.send('zap-point', query).catch(() => {})
  function clear() {
    locked.current = false
    groupIndex.current = 0
    point.current = undefined
    setPick(undefined)
    select(0)
    show([])
    root.current?.focus({ preventScroll: true })
  }
  function choose(i: number) {
    if (!pick || i === groupIndex.current) return
    groupIndex.current = i
    select(i)
    if (!i) show([pick.box])
    else send({ type: 'preview', index: i })
  }
  useLayoutEffect(() => {
    const target = root.current!
    clear()
    function measure() {
      setArea(target.getBoundingClientRect())
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(target)
    // The browser owns the overlay and every click. Forward only scrolling,
    // so links, controls and embedded documents cannot run a selection click.
    function wheel(e: WheelEvent) {
      e.preventDefault()
      if (locked.current) return clear()
      const r = target.getBoundingClientRect()
      const factor = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1
      void view
        .sendInputEvent({
          type: 'mouseWheel',
          x: Math.round(e.clientX - r.left),
          y: Math.round(e.clientY - r.top),
          canScroll: true,
          hasPreciseScrollingDeltas: true,
          deltaX: -e.deltaX * factor,
          deltaY: -e.deltaY * factor,
        })
        .catch(() => {})
    }
    function receive(event: Electron.IpcMessageEvent) {
      if (event.channel !== 'zap-result') return
      const msg = event.args[0] as ZapResponse
      if (msg.type === 'scroll') {
        if (locked.current) clear()
        else if (point.current) send({ type: 'hover', ...point.current })
      }
      if (msg.type === 'hover' && !locked.current && point.current) show(msg.box ? [msg.box] : [])
      if (msg.type === 'layout' && locked.current) {
        measure()
        setPick((old) => old && { ...old, box: msg.box })
        if (groupIndex.current) send({ type: 'preview', index: groupIndex.current })
        else show([msg.box])
      }
      if (msg.type === 'preview' && locked.current && groupIndex.current === msg.index) show(msg.boxes)
      if (msg.type !== 'select' || !locked.current) return
      const next = msg.pick
      if (!next) return clear()
      if (picker) {
        update((d) => {
          if (!d.picker || d.panel?.kind !== 'boost' || d.panel.id !== boost.id) return
          d.pickedSelector = { path: next.groups[0].selector, related: next.groups[1]?.selector }
          d.editingZap = false
          d.picker = false
        })
        return
      }
      measure()
      show([next.box])
      setPick(next)
    }
    function dismiss(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || !locked.current) return
      e.preventDefault()
      e.stopImmediatePropagation()
      clear()
    }
    function outside(e: PointerEvent) {
      if (locked.current && !(e.target as Element).closest('.zap-prompt,.zap-veil')) clear()
    }
    window.addEventListener('keydown', dismiss, true)
    window.addEventListener('pointerdown', outside, true)
    target.addEventListener('wheel', wheel, { passive: false })
    view.addEventListener('ipc-message', receive)
    return () => {
      window.removeEventListener('keydown', dismiss, true)
      window.removeEventListener('pointerdown', outside, true)
      target.removeEventListener('wheel', wheel)
      view.removeEventListener('ipc-message', receive)
      observer.disconnect()
      if (view.isConnected) send({ type: 'clear' })
    }
  }, [view, picker, doc, boost.id])
  function hit(e: MouseEvent, selecting: boolean) {
    if (locked.current) {
      if (selecting) clear()
      return
    }
    const r = e.currentTarget.getBoundingClientRect()
    const pos = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.width }
    point.current = pos
    locked.current = selecting
    send({ type: selecting ? 'select' : 'hover', ...pos })
  }
  return (
    <>
      <div
        ref={root}
        aria-label={picker ? 'Pick an element' : 'Select an element to Zap'}
        className={'zap-veil' + (restore ? ' restoring' : '')}
        tabIndex={-1}
        onPointerMove={(e) => hit(e, false)}
        onPointerLeave={() => {
          point.current = undefined
          if (!locked.current) show([])
        }}
        onClick={(e) => hit(e, true)}
        onContextMenu={(e) => {
          e.preventDefault()
          clear()
        }}
      >
        {!restore &&
          area &&
          matched.map((box, i) => (
            <i aria-hidden key={i} style={zapBounds(box, area.width, area.height)} />
          ))}
      </div>
      {pick && area && (
        <ZapPrompt
          area={area}
          pick={pick}
          index={index}
          choose={choose}
          apply={(i) => {
            changeHidden(boost, pick.groups[i].selector)
            clear()
          }}
          cancel={clear}
        />
      )}
      {!picker && <ZapShelf boost={boost} highlight={restoring} />}
    </>
  )
}

export function BoostZap({ id, doc }: { id: string; doc: { view: Electron.WebviewTag } }) {
  const boost = useUI((s) => {
    if (!s.editingZap || s.panel?.kind !== 'boost' || s.mediaFullscreen) return
    const panel = s.panel
    const { page, profile } = current(s)
    if (page?.id !== id) return
    return s.data.boosts.find(
      (b) => b.id === panel.id && b.profileId === profile.id && b.host === hostOf(page.url),
    )
  })
  const picker = useUI((s) => s.picker)
  if (!boost) return null
  return <Inspector doc={doc} view={doc.view} boost={boost} picker={!!picker} />
}
