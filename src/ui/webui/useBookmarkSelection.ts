import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type KeyboardEvent } from 'react'
import type { BookmarkNode } from '../../shared/bookmarks'
import { showBookmarkRow } from './BookmarkRows'

export function useBookmarkSelection(rows: BookmarkNode[], route: string, query: string) {
  const body = useRef<HTMLElement>(null)
  const [picked, select] = useState(new Set<string>())
  const [cursor, setCursor] = useState(-1)
  const anchor = useRef<string>(undefined)
  const reveal = useRef<string>(undefined)
  const selected = useMemo(
    () => (picked.size ? rows.filter((n) => picked.has(n.id)) : []),
    [rows, picked],
  )

  function clear() {
    anchor.current = undefined
    select(new Set())
  }
  useLayoutEffect(() => {
    clear()
    setCursor(-1)
    if (body.current) body.current.scrollTop = 0
  }, [route, query])
  useLayoutEffect(() => {
    if (reveal.current) {
      const index = rows.findIndex((n) => n.id === reveal.current)
      reveal.current = undefined
      if (index !== -1) {
        pick(index)
        return
      }
    }
    setCursor((old) => Math.min(old, rows.length - 1))
    if (picked.size !== selected.length) select(new Set(selected.map((n) => n.id)))
  }, [rows])
  function pick(i: number, range = false, toggle = false) {
    const row = rows[i]
    if (!row) return
    const next = toggle ? new Set(picked) : new Set<string>()
    const mark = anchor.current
    if (range) {
      const index = mark ? rows.findIndex((node) => node.id === mark) : -1
      const start = index === -1 ? Math.max(cursor, 0) : index
      for (let j = Math.min(i, start); j <= Math.max(i, start); j++) next.add(rows[j].id)
      if (!mark) anchor.current = rows[start].id
    } else {
      anchor.current = row.id
      if (!next.delete(row.id)) next.add(row.id)
    }
    select(next)
    focus(i)
  }
  function focus(index: number) {
    setCursor(index)
    body.current?.focus({ preventScroll: true })
    showBookmarkRow(body.current, index)
  }
  function choose(e: MouseEvent, _item: BookmarkNode, i: number) {
    pick(i, e.shiftKey, e.metaKey || e.ctrlKey)
  }
  function key(e: KeyboardEvent) {
    if (!rows.length || e.altKey || e.target !== body.current) return false
    const modifier = e.metaKey || e.ctrlKey
    if (modifier && e.key.toLowerCase() === 'a') {
      select(new Set(rows.map((n) => n.id)))
      if (cursor < 0) focus(0)
    } else if (e.key === ' ') {
      pick(Math.max(0, cursor), e.shiftKey, modifier)
    } else {
      const page = Math.max(1, Math.floor(body.current!.clientHeight / 40))
      const next =
        e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? rows.length - 1
            : e.key === 'ArrowDown'
              ? cursor + 1
              : e.key === 'ArrowUp'
                ? cursor - 1
                : e.key === 'PageUp'
                  ? cursor - page
                  : e.key === 'PageDown'
                    ? cursor + page
                    : undefined
      if (next === undefined) return false
      const at = Math.min(rows.length - 1, Math.max(0, next))
      if (modifier && !e.shiftKey) focus(at)
      else pick(at, e.shiftKey, modifier)
    }
    e.preventDefault()
    return true
  }
  return { body, picked, cursor, selected, clear, pick, choose, key, reveal }
}
