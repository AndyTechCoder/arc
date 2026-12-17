import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { Check, EllipsisVertical } from 'lucide-react'
import { hostOf } from '../../shared/urls'
import { visitTime, type Visit } from '../../shared/visits'
import { Favicon } from '../common/Icons'
import { openURL } from '../browser/navigation'

function Match({ title, query }: { title: string; query: string }) {
  const index = query ? title.toLowerCase().indexOf(query.toLowerCase()) : -1
  return index < 0 ? (
    title
  ) : (
    <>
      {title.slice(0, index)}
      <b>{title.slice(index, index + query.length)}</b>
      {title.slice(index + query.length)}
    </>
  )
}

export function HistoryItem({
  row,
  query,
  checked,
  toggle,
  selecting,
  openMenu,
  opener,
  grouped,
}: {
  row: Visit
  query: string
  checked: boolean
  selecting: boolean
  toggle: (shift: boolean) => void
  openMenu: (button: HTMLElement) => void
  opener?: string
  grouped: boolean
}) {
  const title = row.title || row.url
  const time = visitTime(row, !!query || grouped)
  const host = hostOf(row.url)
  function open(e: MouseEvent) {
    e.preventDefault()
    if (e.button > 1) return
    openURL(row.url, {
      title,
      referrerId: opener,
      background: e.button === 1 || ((e.ctrlKey || e.metaKey) && !e.shiftKey),
      axis: e.altKey ? 'horizontal' : undefined,
    })
  }
  return (
    <div
      className="wh-row"
      role="row"
      aria-selected={checked}
      onClick={(e) => {
        if (e.target instanceof Element && !e.target.closest('button,a') && (selecting || e.shiftKey))
          toggle(e.shiftKey)
      }}
    >
      <div role="gridcell" className="wh-check-cell">
        <button
          className="wh-check ws-round"
          role="checkbox"
          aria-checked={checked}
          aria-label={[time, title, host].join(' ')}
          onClick={(e) => toggle(e.shiftKey)}
        >
          <span>{checked && <Check size={14} strokeWidth={3} />}</span>
        </button>
        <time
          dateTime={new Date(row.lastVisit).toISOString()}
          title={new Date(row.lastVisit).toLocaleString()}
        >
          {time}
        </time>
      </div>
      <div role="gridcell" className="wh-link">
        <a
          href={row.url}
          title={row.url}
          onClick={open}
          onAuxClick={open}
          onDragStart={(e) => {
            e.dataTransfer.setData('text/uri-list', row.url)
            e.dataTransfer.setData('text/plain', row.url)
          }}
        >
          {row.favicon ? (
            <Favicon url={row.url} favicon={row.favicon} size={16} />
          ) : (
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="7" fill="currentColor" />
              <path
                fill="var(--ws-card)"
                d="M7.3 2.6v1.8L5 6.4v1.3H3.6L2.8 6a5.4 5.4 0 0 1 4.5-3.4ZM3 9l2.3 1 .4 1.2 1.6.8v1.5A5.5 5.5 0 0 1 3 9Zm6.1-1.7h2.4l1.6 1.5-.8.9h-1.1L9.4 12H8v-1.7L6.9 9.2Z"
              />
            </svg>
          )}
          <span className="truncate" dir="auto">
            <Match title={title} query={query} />
          </span>
        </a>
        <span className="truncate">{host}</span>
      </div>
      <div role="gridcell">
        <button
          className="ws-round wh-more"
          aria-label="Actions"
          aria-haspopup="menu"
          onClick={(e) => openMenu(e.currentTarget)}
        >
          <EllipsisVertical size={14} strokeWidth={2.3} />
        </button>
      </div>
    </div>
  )
}

export interface VisitMenu {
  row: Visit
  button: HTMLElement
}
export function VisitActions({
  target,
  close,
  more,
  forget,
}: {
  target: VisitMenu
  close: () => void
  more: () => void
  forget: () => void
}) {
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const popup = menu.current!
    const area = popup.parentElement!.getBoundingClientRect()
    const r = target.button.getBoundingClientRect()
    const top = r.top - area.top + 4
    popup.style.top = Math.max(4, Math.min(top, area.height - popup.offsetHeight - 6)) + 'px'
    popup.style.left = Math.max(4, r.right - area.left - popup.offsetWidth - 4) + 'px'
    popup.querySelector('button')?.focus({ preventScroll: true })
    function outside(e: Event) {
      if (e.target instanceof Node && !popup.contains(e.target)) close()
    }
    document.addEventListener('pointerdown', outside, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [target, close])
  return (
    <div
      ref={menu}
      className="wh-menu"
      role="menu"
      aria-label="History actions"
      onKeyDown={(e) => {
        if (e.key === 'Tab') return close()
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const items = menu.current!.querySelectorAll('button')
        items[document.activeElement === items[0] ? 1 : 0]?.focus()
      }}
    >
      <button role="menuitem" onClick={more}>
        More from this site
      </button>
      <button role="menuitem" onClick={forget}>
        Delete from history
      </button>
    </div>
  )
}
