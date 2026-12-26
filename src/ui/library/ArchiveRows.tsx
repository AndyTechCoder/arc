import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ArchiveEntry, ArchiveFolder, Download } from '../../shared/types'
type Row = ArchiveEntry | ArchiveFolder | Download
function date(item: Row) {
  return 'when' in item ? item.when : item.started
}

// Both lists have 56-point rows. Download progress overlays the row.
const row = 56
const heading = 27
function positions<T extends Row>(items: T[]) {
  let height = 0
  let previous: number | undefined
  const rows = items.map((entry, index) => {
    const instant = new Date(date(entry))
    const localDate = instant.setHours(0, 0, 0, 0)
    const header = previous !== localDate
    previous = localDate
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
  return { height, rows, at }
}

export function ArchiveRows<T extends Row>({
  label = 'Archived Tabs',
  items,
  selected,
  day,
  children,
}: {
  items: T[]
  label?: string
  selected?: string
  day: (ms: number) => string
  children: (item: T) => ReactNode
}) {
  const layout = useMemo(() => positions(items), [items])
  const list = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ start: 0, end: 24 })
  const [focus, setFocus] = useState<string>()
  const anchor = useRef<{ entry: T; offset: number } | undefined>(undefined)

  useLayoutEffect(() => {
    const scroll = list.current!.parentElement!
    const last = anchor.current
    if (!last) scroll.scrollTop = 0
    else {
      // Preserve a reader's place if another window closes a tab above it.
      const index = items.indexOf(last.entry)
      if (index >= 0) scroll.scrollTop = layout.rows[index].top + last.offset
    }
    function measure() {
      const y = scroll.scrollTop
      const height = scroll.clientHeight
      const first = layout.rows[layout.at(y)]
      anchor.current = y ? { entry: first.entry, offset: y - first.top } : undefined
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
  }, [items, layout])

  // Keyboard navigation between distant image downloads needs the next
  // thumbnail mounted before the preview can scroll to it and fly back.
  const held = selected ?? focus
  const focused = useMemo(() => (held ? items.findIndex((item) => item.id === held) : -1), [items, held])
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
          {header && <h4>{day(date(entry))}</h4>}
          {children(entry)}
        </div>
      ))}
    </div>
  )
}
