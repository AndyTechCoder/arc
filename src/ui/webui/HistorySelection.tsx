import { useLayoutEffect, useRef } from 'react'
import { X } from 'lucide-react'
import type { Visit } from '../../shared/visits'
import { addTab, pageFor } from '../../shared/workspace'
import { webURL } from '../../shared/urls'
import { focusContent, openURL } from '../browser/navigation'
import { current, get, organize, selectInWindow } from '../store'

export function openVisits(rows: Pick<Visit, 'url' | 'title'>[]) {
  if (!rows.length) return
  if (rows.length === 1 || get().little) {
    const row = rows[0]
    openURL(row.url, { title: row.title, referrerId: current().tab?.id })
    return
  }
  // Restore a set in visual order as a single undoable change. Background
  // tabs can wait for selection before creating their own Chromium surfaces.
  organize('Open Tabs', (s) => {
    const { space, tab } = current(s)
    const first = tab ? space.today.indexOf(tab.id) + 1 : 0
    let index = first
    for (const row of rows) {
      if (!webURL(row.url)) continue
      const added = addTab(
        s.data,
        pageFor(row.url, row.title),
        { spaceId: space.id, zone: 'today', index },
        index === first,
      )
      added.referrerId = tab?.id
      if (tab) added.pages[0].referrerPageId = tab.activePage
      if (index === first) selectInWindow(s, added.id)
      index++
    }
  })
  focusContent()
}

export function SelectedHeader({
  count,
  clear,
  open,
  remove,
}: {
  count: number
  clear: () => void
  open: () => void
  remove: () => void
}) {
  return (
    <header className="ws-header wh-selected">
      <button className="ws-round" aria-label="Clear selection" onClick={clear}>
        <X size={18} />
      </button>
      <span role="status">{count} selected</span>
      <button className="ws-button" onClick={open}>
        Open
      </button>
      <button className="ws-button" onClick={remove}>
        Delete
      </button>
    </header>
  )
}

export type HistoryConfirmation = { kind: 'delete' | 'open'; rows: Visit[] }
export function ConfirmVisits({
  prompt,
  close,
  confirm,
}: {
  prompt: HistoryConfirmation
  close: () => void
  confirm: () => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const remove = prompt.kind === 'delete'
  const label = remove ? 'Delete selected items' : 'Open ' + prompt.rows.length + ' tabs?'
  useLayoutEffect(() => {
    box.current?.querySelector('button')?.focus()
  }, [])
  return (
    <div
      className="wh-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        className="wh-confirm"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        ref={box}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return
          event.preventDefault()
          const buttons = box.current!.querySelectorAll('button')
          buttons[document.activeElement === buttons[0] ? 1 : 0].focus()
        }}
      >
        <h2>{label}</h2>
        <p>
          {remove
            ? 'Are you sure you want to delete these pages from your history?'
            : 'Opening many tabs can slow down your browser.'}
        </p>
        <div>
          <button className="ws-button" onClick={close}>
            Cancel
          </button>
          <button className="ws-button main" onClick={confirm}>
            {remove ? 'Delete' : 'Open'}
          </button>
        </div>
      </div>
    </div>
  )
}
