import { useEffect, useReducer, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ArchiveEntry, ArchiveFolder, Download } from '../../shared/types'
import { libraryDays } from './libraryDays'

type Row = ArchiveEntry | ArchiveFolder | Download
function date(item: Row) {
  return 'when' in item ? item.when : item.started
}

// Both lists have 56-point rows. Download progress overlays the row.
const row = 56
const heading = 27
function positions<T extends Row>(items: T[], groupByDay: boolean) {
  let height = 0
  const days = groupByDay ? libraryDays() : undefined
  const rows = items.map((entry, index) => {
    const header = days?.heading(date(entry))
    const top = height
    height += row + (header ? heading : 0)
    return { top, index, entry, header }
  })
  function at(y: number) {
    let low = 0
    let high = rows.length
    while (low < high) {
      const mid = Math.floor((low + high) / 2)
      if (rows[mid].top > y) high = mid
      else low = mid + 1
    }
    return Math.max(0, low - 1)
  }
  return { height, rows, at, days }
}

export function ArchiveRows<T extends Row>({
  label = 'Archived Tabs',
  groupByDay = true,
  items,
  selected,
  children,
}: {
  items: T[]
  label?: string
  groupByDay?: boolean
  selected?: string
  children: (item: T) => ReactNode
}) {
  const [revision, refresh] = useReducer((n: number) => n + 1, 0)
  const layout = useMemo(() => positions(items, groupByDay), [items, groupByDay, revision])
  // A Library left open overnight keeps the focused row mounted.
  // Wake only when a label changes, and check for clock changes on focus.
  useEffect(() => {
    const { days } = layout
    if (!days) return
    const timer = window.setTimeout(refresh, Math.max(0, days.next - Date.now()))
    const check = () => {
      const now = new Date()
      if (
        now.getTime() >= days.next ||
        now.getTime() < days.now ||
        now.getTimezoneOffset() !== days.offset
      )
        refresh()
    }
    window.addEventListener('focus', check)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', check)
    }
  }, [layout])
  const list = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 24 })
  const [focus, setFocus] = useState<string>()
  const anchor = useRef<{ id: string; offset: number; y: number } | undefined>(undefined)
  // An arrow and Escape can arrive in one frame, before the scroll
  // event for a jump to a distant image. Retain the actual button for
  // the closing commit so the dialog can focus it in its layout effect.
  // From there onFocus and the ordinary viewport take over.
  const [returning, retain] = useState(selected)
  useLayoutEffect(() => retain(selected), [selected])
  const held = selected ?? returning ?? focus
  const focused = useMemo(() => (held ? items.findIndex((item) => item.id === held) : -1), [items, held])

  useLayoutEffect(() => {
    const scroll = list.current!.parentElement!
    const last = anchor.current
    if (!last) scroll.scrollTop = 0
    else if (last.y > 0 && last.y === scroll.scrollTop) {
      // Re-anchor only a stationary viewport. The compositor may have
      // scrolled since the last event, e.g. while a page was arriving.
      // IDs survive progress updates and changes from another window.
      const current = layout.rows.find(({ entry }) => entry.id === last.id)
      if (current) scroll.scrollTop = current.top + (current.header ? heading : 0) + last.offset
    }
    function measure() {
      const y = scroll.scrollTop
      const height = scroll.clientHeight
      const active = layout.rows[focused]
      const first =
        active && active.top >= y && active.top < y + height ? active : layout.rows[layout.at(y)]
      anchor.current = first && {
        id: first.entry.id,
        offset: y - first.top - (first.header ? heading : 0),
        y,
      }
      const start = layout.at(y - height)
      const end = Math.min(items.length, layout.at(y + height * 2) + 1)
      setRange((old) => (old.start === start && old.end === end ? old : { start, end }))
    }
    measure()
    const resize = new ResizeObserver(measure)
    resize.observe(scroll)
    scroll.addEventListener('scroll', measure)
    return () => {
      scroll.removeEventListener('scroll', measure)
      resize.disconnect()
    }
  }, [items, layout, focused])

  const visible = layout.rows.slice(range.start, range.end)
  // With keyboard focus on a row the user may still scroll by trackpad.
  // Retain the actual buttons and the adjacent Tab destinations.
  if (focused >= 0) {
    for (const item of layout.rows.slice(Math.max(focused - 1, 0), focused + 2))
      if (item.index < range.start || item.index >= range.end) visible.push(item)
    visible.sort((a, b) => a.index - b.index)
  }
  return (
    <div
      className="day-list archive-rows"
      ref={list}
      style={{ height: layout.height + 10 }}
      role="list"
      aria-label={label}
    >
      {visible.map(({ entry, index, header, top }) => (
        <div
          key={entry.id}
          className="day-item"
          style={{ top }}
          role="listitem"
          aria-posinset={index + 1}
          aria-setsize={items.length}
          onFocus={() => setFocus(entry.id)}
          onBlur={(event) => {
            // Blur fires before the next button receives focus. Don't
            // unmount that destination during a Tab within the list.
            if (!list.current?.contains(event.relatedTarget)) setFocus(undefined)
          }}
        >
          {header && <h4>{layout.days?.format(header)}</h4>}
          {children(entry)}
        </div>
      ))}
    </div>
  )
}
