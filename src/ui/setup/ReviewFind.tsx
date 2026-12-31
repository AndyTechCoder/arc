import { ChevronDown, ChevronUp, Search, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { get } from '../store'
import {
  type SearchResults,
  clearSwitchHighlights,
  findSwitchText,
  showSwitchMatch,
  switchControl,
  switchFind,
} from './switchFind'

const limit = 160

export function ReviewFind({
  body,
  heading,
}: {
  body: RefObject<HTMLDivElement | null>
  heading?: string
}) {
  const [query, search] = useState<string>()
  const open = query !== undefined
  const term = query?.trim() ?? ''
  const input = useRef<HTMLInputElement>(null)
  const before = useRef<HTMLElement | null>(null)
  const matches = useRef<SearchResults | undefined>(undefined)
  const current = useRef<Text | undefined>(undefined)
  const cursor = useRef(0)
  const [position, setPosition] = useState({ index: 0, count: 0 })

  function select(index: number, scroll = true) {
    const found = matches.current
    const host = body.current
    if (!found || !host) return
    const count = found.count
    cursor.current = count ? (index + count) % count : 0
    current.current = showSwitchMatch(host, found, cursor.current, scroll)
    setPosition({ index: cursor.current, count })
  }
  function finish(jump = false) {
    const target = jump && current.current ? switchControl(current.current) : before.current
    search(undefined)
    const host = body.current
    if (!host) return
    if (target && target.isConnected && host.closest('.arc-switch')?.contains(target)) {
      target.focus({ preventScroll: true })
      if (jump) target.scrollIntoView({ block: 'nearest' })
    } else host.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!open) return
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [open])
  useLayoutEffect(() => {
    const host = body.current
    if (!open || !host) return
    function escape(e: KeyboardEvent) {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.shiftKey ||
        get().sheet ||
        document.querySelector('dialog:modal')
      )
        return
      e.preventDefault()
      e.stopPropagation()
      finish()
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  }, [open])
  useEffect(() => {
    const host = body.current
    if (!host) return
    function command(event: Event) {
      if (!host || get().sheet || document.querySelector('dialog:modal')) return
      const action = (event as CustomEvent<string>).detail
      if (!open)
        before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      let selected = ''
      if (action === 'findSelection') {
        const s = document.getSelection()
        if (s?.anchorNode && s.focusNode && host.contains(s.anchorNode) && host.contains(s.focusNode))
          selected = s.toString().slice(0, limit).trim()
      }
      if (!open || selected) search(selected)
      else if (action === 'findNext' || action === 'findPrev')
        select(cursor.current + (action === 'findNext' ? 1 : -1))
      input.current?.focus({ preventScroll: true })
      if (action === 'find' || selected) input.current?.select()
    }
    host.addEventListener('arc:switch-find', command)
    return () => host.removeEventListener('arc:switch-find', command)
  }, [open, body])
  useLayoutEffect(() => {
    const host = body.current
    if (!open || !host) return
    matches.current = findSwitchText(host, term)
    select(0)
    // Keep an open result stable if the user expands a section, opens a
    // different review page or toggles a choice with dependent controls.
    const changes = new MutationObserver(() => {
      const previous = current.current
      const priorRow = matches.current?.rows.find((r) => r.node === previous)
      const localIndex = priorRow ? cursor.current - priorRow.first : 0
      const found = findSwitchText(host, term)
      matches.current = found
      const row = found.rows.find((r) => r.node === previous)
      const next = row
        ? row.first + Math.min(localIndex, row.offsets.length - 1)
        : Math.min(cursor.current, Math.max(found.count - 1, 0))
      select(next, false)
    })
    if (term)
      changes.observe(host, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['hidden', 'open', 'aria-hidden'],
      })
    return () => {
      changes.disconnect()
      clearSwitchHighlights()
      matches.current = undefined
      current.current = undefined
    }
  }, [open, term, body])

  if (!open)
    return heading ? (
      <button
        className="switch-lookup"
        onClick={() => switchFind()}
        aria-label="Find in switch"
        title="Find in switch"
      >
        <Search size={16} />
      </button>
    ) : null
  const { count, index } = position
  return (
    <div role="search" aria-label="Find in switch" className="switch-search">
      <div className="switch-query">
        <Search size={15} />
        <input
          ref={input}
          value={query}
          aria-label="Find in switch"
          placeholder="Find in switch"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={limit}
          onChange={(e) => search(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey)
              return
            if (e.key === 'Tab' && !e.shiftKey && current.current && switchControl(current.current)) {
              e.preventDefault()
              finish(true)
            } else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              select(
                cursor.current + (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey) ? -1 : 1),
              )
            }
          }}
        />
        <span role="status" aria-live="polite">
          {!term ? '' : count ? index + 1 + ' of ' + count : 'No matches'}
        </span>
      </div>
      <button aria-label="Previous match" disabled={!count} onClick={() => select(cursor.current - 1)}>
        <ChevronUp size={16} />
      </button>
      <button aria-label="Next match" disabled={!count} onClick={() => select(cursor.current + 1)}>
        <ChevronDown size={16} />
      </button>
      <button aria-label="Close find" onClick={() => finish()}>
        <X size={15} />
      </button>
    </div>
  )
}
