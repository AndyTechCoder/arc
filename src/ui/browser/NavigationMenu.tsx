import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react'
import { historyPosition, type NavigationRow } from '../../shared/backForward'
import { displayURL } from '../../shared/urls'
import { current, dismiss, get, useUI, type Panel } from '../store'
import { focusContent, guestAction, openURL } from './navigation'

export function NavigationMenu({ panel }: { panel: Extract<Panel, { kind: 'navigationMenu' }> }) {
  const anchor = useUI((s) => s.anchor)
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const focused = useUI((s) => s.focused)
  const { rows, forward } = panel
  const [picked, pick] = useState(-1)
  const [closing, close] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const timer = useRef(0)
  useLayoutEffect(() => {
    root.current?.focus({ preventScroll: true })
    const resize = () => {
      if (get().panel === panel) dismiss()
    }
    window.addEventListener('resize', resize)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('resize', resize)
    }
  }, [panel])
  useEffect(() => {
    if (!focused && get().panel === panel) dismiss()
  }, [focused, panel])
  useLayoutEffect(() => {
    if (picked >= 0)
      root.current?.querySelectorAll('button')[picked]?.scrollIntoView({ block: 'nearest' })
  }, [picked])
  if (!anchor) return null
  const { left, top, arrow, visible } = historyPosition(anchor, rows.length, innerWidth, innerHeight)
  function finish(row?: NavigationRow, tab = false) {
    if (closing) return
    function commit() {
      if (get().panel !== panel) return
      const { page } = current()
      dismiss()
      if (!row || page?.id !== panel.id || page.url !== panel.url) return focusContent()
      if (tab)
        openURL(row.url, { title: row.title, destination: { zone: 'today', spaceId: get().spaceId } })
      else {
        if (row.index === 'opener') void guestAction('back', page)
        else void guestAction('restore', page, row.index, row.url)
        focusContent()
      }
    }
    if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return commit()
    close(true)
    timer.current = window.setTimeout(commit, 70)
  }
  function key(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey) return
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'Escape', 'Tab', 'Enter', ' '].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') return finish()
    if (e.key === 'Enter' || e.key === ' ') return finish(rows[picked < 0 ? 0 : picked])
    if (e.key === 'Home') return pick(0)
    if (e.key === 'End') return pick(rows.length - 1)
    const down = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)
    pick(down ? (picked + 1) % rows.length : picked <= 0 ? rows.length - 1 : picked - 1)
  }
  return (
    <div
      className="dismiss-layer"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) finish()
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={root}
        role="menu"
        tabIndex={-1}
        aria-label={forward ? 'Forward history' : 'Back history'}
        aria-activedescendant={picked >= 0 ? 'previous-page-' + picked : undefined}
        className={'navigation-menu' + (dark ? ' menu-dark' : '') + (closing ? ' closing' : '')}
        onKeyDown={key}
        style={{ left, top, '--tip-x': arrow + 'px' } as CSSProperties}
      >
        <div className="history-options" style={{ height: visible }} onPointerLeave={() => pick(-1)}>
          {rows.map((row, i) => {
            const title = row.title.trim() || displayURL(row.url)
            return (
              <button
                key={row.index}
                id={'previous-page-' + i}
                role="menuitem"
                aria-label={title}
                tabIndex={-1}
                className={i === picked ? 'chosen' : ''}
                onPointerEnter={() => pick(i)}
                onPointerMove={() => {
                  if (picked !== i) pick(i)
                }}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => finish(row, e.metaKey || e.ctrlKey)}
                onAuxClick={(e) => {
                  if (e.button === 1) finish(row, true)
                }}
              >
                {row.favicon?.startsWith('data:image/') ? (
                  <img width={16} height={16} alt="" draggable={false} src={row.favicon} />
                ) : (
                  <i aria-hidden />
                )}
                <span className="truncate">{title}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
