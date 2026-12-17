import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import type { ID } from '../../shared/types'
import { get, update, useUI } from '../store'
import { openBar } from '../browser/navigation'
import { showSidebarRow } from './TabViewport'

export function SearchMark() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="6.43" cy="6.43" r="4.625" />
      <path d="M9.77 9.77 12.2 12.2" />
    </svg>
  )
}

const target = 'sidebar-key-target'
export function ringId(spaceId: ID, id: ID | null) {
  const ring = get().sidebarRing
  return ring && ring.spaceId === spaceId && ring.id === id ? target : undefined
}

function finish() {
  if (get().sidebarRing)
    update((s) => {
      s.sidebarRing = undefined
    })
}

// The field owns text input (including composition and paste). The ring
// can move independently without opening a page or changing the MRU.
export function SidebarSearch() {
  const field = useRef<HTMLInputElement>(null)
  const ring = useUI((s) => s.sidebarRing)
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true })
    window.addEventListener('pointerdown', finish, true)
    return () => window.removeEventListener('pointerdown', finish, true)
  }, [])
  useLayoutEffect(() => {
    const row = document.getElementById(target)
    if (row) showSidebarRow(row)
  }, [ring])
  function search(value: string) {
    if (value && get().sidebarRing) openBar('new', value, undefined, undefined, true)
  }
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.key === 'Process') return
    if (e.metaKey || e.ctrlKey) {
      if (!['Meta', 'Control', 'Shift', 'Alt'].includes(e.key) && e.key.toLowerCase() !== 'v') finish()
      return
    }
    if (e.altKey || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    const current = document.getElementById(target)
    if (e.key === 'Enter') {
      if (!e.repeat) current?.click()
      return
    }
    const stops = [
      ...document.querySelectorAll<HTMLElement>('.sidebar :is(.favorite,.side-row):not(.incoming *)'),
    ]
    if (!stops.length) return
    const index = current ? stops.indexOf(current) : -1
    const next = e.key === 'ArrowDown' ? index + 1 : index < 0 ? stops.length - 1 : index - 1
    const row = stops[(next + stops.length) % stops.length]
    update((s) => {
      if (s.sidebarRing) s.sidebarRing.id = row.dataset.item ?? null
    })
  }
  return (
    <div className="address empty sidebar-search">
      <div className="address-body">
        <SearchMark />
        <input
          ref={field}
          aria-label="Search Sidebar"
          aria-controls="sidebar-stops"
          aria-activedescendant={target}
          spellCheck={false}
          autoComplete="off"
          placeholder="Search..."
          onKeyDown={key}
          onBlur={(event) => {
            // Returning from a dismissed Command Bar sends focus to the
            // page across a process boundary. Its acknowledgement can
            // arrive after a newer Reveal. Actual clicks inside the page
            // clear the ring independently in engage().
            if (event.relatedTarget instanceof HTMLElement && !event.relatedTarget.matches('webview')) {
              finish()
              return
            }
            const input = event.currentTarget
            requestAnimationFrame(() => {
              if (input.isConnected && get().sidebarRing && get().focused)
                input.focus({ preventScroll: true })
            })
          }}
          onInput={(e) => {
            if (!(e.nativeEvent as InputEvent).isComposing) search(e.currentTarget.value)
          }}
          onCompositionEnd={(e) => search(e.currentTarget.value)}
        />
      </div>
    </div>
  )
}
