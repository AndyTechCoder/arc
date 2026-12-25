import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Menu, Search, X } from 'lucide-react'
import type { Page } from '../../shared/types'
import { watchHistorySwipe } from '../../shared/historySwipe'
import { swipeHistory } from '../browser/historySwipe'
import { AppMark } from '../common/Icons'
import { get, useUI } from '../store'

export function useWebUI(page: Page, breakpoint: number, blocked = false, beforeFind?: () => void) {
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const reload = useUI((s) => s.webUIHistory[page.id]?.reload)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [expanded, expand] = useState(false)
  const [pendingFocus, focus] = useState(false)
  const [drawer, show] = useState(false)
  const [narrow, collapse] = useState(false)
  const search = !!query.trim()
  function reset() {
    setQuery('')
    focus(false)
    expand(false)
    show(false)
  }
  useLayoutEffect(() => {
    const surface = root.current
    if (!surface || drawer || blocked) return
    return watchHistorySwipe(
      surface,
      () =>
        !!surface.closest('.page-frame.visible') && !get().panel && !surface.querySelector('.ws-shade'),
      (distance, released) => swipeHistory(page.id, distance, released, surface),
      (notify) => window.arc.on('scrollPhase', notify),
    )
  }, [page.id, page.url, drawer, reload, blocked])
  useLayoutEffect(() => {
    const surface = root.current
    if (!surface) return
    const measure = (width: number) => {
      collapse(width < breakpoint)
      if (width >= breakpoint) show(false)
    }
    // Mount the correct navigation before first paint, including when a
    // compact internal page is restored inside one pane of a split.
    measure(surface.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width))
    observer.observe(surface)
    return () => observer.disconnect()
  }, [breakpoint])
  function focusSearch() {
    show(false)
    expand(true)
    focus(true)
  }
  const find = useEffectEvent(() => {
    if (blocked) return
    const dialog = root.current?.querySelector('.ws-shade')
    if (dialog) {
      const field = dialog.querySelector<HTMLInputElement>('.ws-language-search input')
      field?.focus()
      field?.select()
      return
    }
    beforeFind?.()
    focusSearch()
  })
  useLayoutEffect(() => {
    const surface = root.current
    if (!surface) return
    const listener = () => find()
    surface.addEventListener('webui-find', listener)
    return () => surface.removeEventListener('webui-find', listener)
  }, [])
  // An input in compact mode is hidden until the next React commit. Focus
  // it after that layout, even if a selection header was just dismissed.
  useLayoutEffect(() => {
    if (!expanded || !pendingFocus || !input.current) return
    input.current.focus({ preventScroll: true })
    input.current.select()
    focus(false)
  }, [expanded, pendingFocus])

  return {
    dark,
    reload,
    root,
    input,
    query,
    setQuery,
    expanded,
    expand,
    drawer,
    show,
    narrow,
    search,
    reset,
    focusSearch,
  }
}
type Frame = { title: string; frame: ReturnType<typeof useWebUI> }
export function WebHeader({
  title,
  frame,
  raised = false,
  children,
}: Frame & { raised?: boolean; children?: ReactNode }) {
  const { narrow, expanded, drawer, show, search, reset, focusSearch, input, query, setQuery } = frame
  const label = 'Search ' + title.toLowerCase()
  const exitButton = title === 'Settings' && narrow && expanded
  return (
    <header className="ws-header" data-raised={raised}>
      {(!narrow || !expanded) && (
        <div className="ws-brand">
          {narrow ? (
            <button
              aria-label="Main menu"
              aria-expanded={drawer}
              className="ws-round"
              onClick={() => show(!drawer)}
            >
              {title !== 'Settings' ? (
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
                  <path
                    stroke="currentColor"
                    strokeWidth="1.6"
                    d="M3.3 6H16.7M3.3 10H16.7M3.3 14H16.7"
                  />
                </svg>
              ) : (
                <Menu size={21} />
              )}
            </button>
          ) : (
            <AppMark size={25} />
          )}
          <h1>{title}</h1>
        </div>
      )}
      <div className="ws-search-area">
        <div className="ws-search" data-open={!narrow || expanded || search}>
          <button
            aria-label={exitButton ? 'Exit search' : label}
            className="ws-round"
            onClick={() => (exitButton ? reset() : focusSearch())}
          >
            {exitButton ? <ArrowLeft size={20} /> : <Search size={17} strokeWidth={2.4} />}
          </button>
          <input
            type={title !== 'Settings' ? 'search' : 'text'}
            aria-label={label}
            placeholder={label}
            ref={input}
            spellCheck={false}
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                reset()
              }
            }}
          />
          {query && (
            <button
              className="ws-round"
              aria-label="Clear search"
              onClick={() => {
                setQuery('')
                input.current?.focus()
              }}
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>
      {children}
    </header>
  )
}

export function WebDrawer({ title, frame, children }: Frame & { children: ReactNode }) {
  if (!frame.narrow || !frame.drawer) return null
  return (
    <>
      <button className="ws-backdrop" aria-label="Dismiss menu" onClick={() => frame.show(false)} />
      <div className="ws-drawer">
        <div className="ws-brand">
          <AppMark size={24} />
          <h1>{title}</h1>
        </div>
        {children}
      </div>
    </>
  )
}
