import { useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ID } from '../../shared/types'
import { current, get, liveViews, update, useUI } from '../store'
import { clearNoticeSearch, noticeFrame, searchNotices } from '../webui/noticeSearch'
import { IconButton } from '../common/Controls'
import { focusContent, guestAction } from './navigation'

// Keep searches out of shared workspaces, history and the system clipboard.
// A Private or Blank Window has its own renderer and its own last queries.
const previous = new Map<ID, string>()
export function forgetSearch(profileId: ID) {
  previous.delete(profileId)
  if (get().find && current().profile.id === profileId) stopFind()
}

export async function findSelection() {
  const { page } = current()
  if (!page) return
  const result = await guestAction('findSelection', page)
  if (current().page?.id !== page.id || typeof result !== 'string' || !result) return
  openFind(result.replace(/[\r\n]+/g, ' ').slice(0, 2048))
}

export function openFind(query?: string) {
  // Select the restored or replacement query in the opening command.
  // Waiting for the next paint could overwrite a click or an early edit.
  if (!get().find || query !== undefined) flushSync(() => findInPage(undefined, query))
  const field = document.querySelector<HTMLInputElement>('.find input')
  field?.focus()
  field?.select()
}

export function findInPage(next?: boolean, query?: string) {
  const { page, profile } = current()
  const view = page && liveViews.get(page.id)
  const last = get().find
  if (!page) return
  const text = query ?? last?.query ?? previous.get(profile.id) ?? ''
  const continuing = next !== undefined && last?.pageId === page.id && last?.query === text
  if (!view) {
    const doc = noticeFrame(page.id)?.contentDocument
    if (!doc) return
    const counts = searchNotices(doc, text, continuing ? next : undefined)
    if (text) previous.set(profile.id, text)
    else previous.delete(profile.id)
    update((s) => {
      s.find = { pageId: page.id, query: text, pending: false, ...counts }
    })
    return
  }
  let requestId: number | undefined
  if (text) {
    // Electron passes findNext to Blink's new_session flag. Reusing
    // the current session is what advances the highlighted match.
    requestId = view.findInPage(text, { forward: next !== false, findNext: !continuing })
    previous.set(profile.id, text)
  } else {
    if (last?.query) view.stopFindInPage('clearSelection')
    previous.delete(profile.id)
  }
  update((state) => {
    state.find = {
      pageId: page.id,
      requestId,
      query: text,
      current: continuing ? last.current : 0,
      matches: continuing ? last.matches : 0,
      pending: !!text,
      left: last?.left,
    }
  })
}

export function foundInPage(view: Electron.WebviewTag, pageId: ID, result: Electron.FoundInPageResult) {
  const find = get().find
  if (
    !find ||
    find.pageId !== pageId ||
    find.requestId !== result.requestId ||
    liveViews.get(pageId) !== view
  )
    return
  const { matches, activeMatchOrdinal, selectionArea: area, finalUpdate } = result
  const width = view.clientWidth
  update((state) => {
    const current = state.find!
    if (matches >= 0) current.matches = matches
    if (activeMatchOrdinal >= 0) current.current = activeMatchOrdinal
    if (finalUpdate) current.pending = false
    if (!current.matches) current.left = false
    else if (area?.width) current.left = area.y < 45 && area.x + area.width > width - 314 && width > 330
  })
}

export function stopFind() {
  update((s) => {
    s.find = undefined
  })
  focusContent()
}

function FindArrow({ down = false }: { down?: boolean }) {
  return (
    <svg
      aria-hidden
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={down ? 1.58 : 1.53}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path
        d="M8 3.6V12.85M3.3 8.3 8 3.6l4.7 4.7"
        transform={down ? 'translate(0 16.31) scale(1 -1)' : 'translate(0 -0.09)'}
      />
    </svg>
  )
}

export function FindBar({ id }: { id: ID }) {
  const find = useUI((s) => (s.find?.pageId === id ? s.find : undefined))
  const open = !!find
  const input = useRef<HTMLInputElement>(null)
  const [marked, setMarked] = useState<string>()
  useLayoutEffect(() => {
    if (!open) {
      setMarked(undefined)
      return
    }
    const view = liveViews.get(id)
    input.current?.focus()
    return () => {
      if (!view) clearNoticeSearch(noticeFrame(id)?.contentDocument)
      if (view?.isConnected) view.stopFindInPage('clearSelection')
    }
  }, [id, open])
  if (!find) return null
  const { matches, query, pending } = find
  const commit = (text: string) => {
    setMarked(undefined)
    const active = get().find
    // A real search can scroll the page and expand hidden content.
    // Wait for the IME to commit. A cancellation keeps the match index.
    if (active?.pageId === id && active.query !== text && current().page?.id === id)
      findInPage(undefined, text)
  }
  return (
    <div className={'find' + (find.left ? ' left' : '')} role="search" aria-label="Find in page">
      <svg
        aria-hidden
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.42"
        strokeLinecap="round"
      >
        <circle cx="6.87" cy="7.04" r="4.98" />
        <path d="M10.38 10.49 13.12 13.25" />
      </svg>
      <input
        ref={input}
        value={marked ?? query}
        aria-label="Find in page"
        placeholder="Find in page…"
        maxLength={2048}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          if ((e.nativeEvent as InputEvent).isComposing) setMarked(e.currentTarget.value)
          else commit(e.currentTarget.value)
        }}
        onCompositionEnd={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || marked !== undefined) return
          if (e.key === 'Enter') {
            e.preventDefault()
            if (query) findInPage(!e.shiftKey)
            return
          }
          // Keep the text selection fixed while stepping through matches.
          // Modified arrows still belong to the system text editor.
          if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          if (matches) findInPage(e.key === 'ArrowDown')
        }}
      />
      <span
        role="status"
        aria-live="polite"
        className={query && !pending && !matches ? 'no-match' : undefined}
      >
        {query && (matches ? find.current + '/' + matches : !pending && 'NOT FOUND')}
      </span>
      {!!matches && (
        <>
          <IconButton
            label="Previous Match"
            action="findPrev"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => findInPage(false)}
          >
            <FindArrow />
          </IconButton>
          <IconButton
            label="Next Match"
            action="findNext"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => findInPage(true)}
          >
            <FindArrow down />
          </IconButton>
        </>
      )}
      <IconButton label="Close Find" onClick={stopFind}>
        <svg
          aria-hidden
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.62"
          strokeLinecap="round"
        >
          <path d="M4.06 4.285 11.94 12.165M11.94 4.285 4.06 12.165" />
        </svg>
      </IconButton>
    </div>
  )
}
