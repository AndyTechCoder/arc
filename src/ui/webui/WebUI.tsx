import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeft, Menu, Search, X } from 'lucide-react'
import type { Page } from '../../shared/types'
import { watchHistorySwipe } from '../../shared/historySwipe'
import { swipeHistory, windowHistoryPhases } from '../browser/historySwipe'
import { get, pageAddress, useUI } from '../store'
import { maxInternalSearch, webSearch } from '../../shared/webUI'
import { openWebUI } from '../browser/navigation'
import { SectionIcon } from './SettingsIcons'

// The text in the field may still be marked by an input method. Only
// a finished search belongs in results and in this window's Back stack.
function useToolbarSearch(
  page: Page,
  address: string,
  reload: number | undefined,
  query: string,
  publish: (term: string) => void,
) {
  const [draft, setDraft] = useState<string>()
  const pending = useRef<number>(0)
  const sent = useRef<string>(undefined)
  function stop() {
    clearTimeout(pending.current)
    pending.current = 0
  }
  useLayoutEffect(() => {
    // Preserve the typed spaces and caret when our own request commits.
    // Back, Forward and other navigation replace the field immediately.
    if (sent.current !== query) setDraft(undefined)
    sent.current = undefined
    return stop
  }, [page.id, address, reload, query])
  function submit(raw: string) {
    stop()
    const term = raw.replace(/\s+/g, ' ').replace(/^ /, '')
    if (query === term) return
    sent.current = term
    publish(term)
  }
  function edit(raw: string, marked = false) {
    stop()
    setDraft(raw)
    if (marked) return
    if (!raw) return submit('')
    // ArcCore 1.178.2's common search field counts UTF-16 code units.
    const ms = [500, 400, 300, 200][Math.min(3, raw.length - 1)]
    pending.current = window.setTimeout(() => submit(raw), ms)
  }
  function discard() {
    stop()
    setDraft(undefined)
  }
  return { value: draft ?? query, edit, stop, submit, discard }
}

export function useWebUI(
  page: Page,
  breakpoint: number,
  blocked = false,
  beforeFind?: () => void,
  routeSearch?: (text: string) => string,
) {
  const dark = useUI((s) =>
    s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
  )
  const reload = useUI((s) => s.webUIHistory[page.id]?.reload)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [local, setLocal] = useState('')
  const address = useUI((s) => (routeSearch ? pageAddress(page, s) : ''))
  const query = routeSearch ? (webSearch(address)?.query ?? '') : local
  function setQuery(value: string) {
    if (!routeSearch) setLocal(value)
    else if (query !== value) openWebUI(page, routeSearch(value), true)
  }
  const field = useToolbarSearch(page, address, reload, query, setQuery)
  const [expanded, expand] = useState(false)
  const [pendingFocus, focus] = useState(false)
  const [drawer, show] = useState(false)
  const [narrow, collapse] = useState(false)
  const search = !!query.trim()
  function collapseSearch() {
    field.discard()
    focus(false)
    expand(false)
    show(false)
  }
  function reset() {
    setQuery('')
    collapseSearch()
  }
  useLayoutEffect(() => {
    // A compact header reached by Back or a pasted link must make room
    // for the restored search field, even when it did not receive focus.
    if (routeSearch && query) expand(true)
  }, [address])
  useLayoutEffect(() => {
    const surface = root.current
    if (!surface || drawer || blocked) return
    return watchHistorySwipe(
      surface,
      () =>
        !!surface.closest('.page-frame.visible') && !get().panel && !surface.querySelector('.ws-shade'),
      (distance, released) => swipeHistory(page.id, distance, released, surface),
      windowHistoryPhases,
    )
  }, [page.id, page.url, drawer, reload, blocked])
  useLayoutEffect(() => {
    const surface = root.current
    if (!surface) return
    // A pane switch can focus the page without selecting a field or
    // inserting a new stop in its normal Tab order.
    surface.tabIndex = -1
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
    field,
    expanded,
    expand,
    drawer,
    show,
    narrow,
    search,
    reset,
    collapseSearch,
    maxLength: routeSearch ? maxInternalSearch : undefined,
    focusSearch,
  }
}
// The monochrome toolbar mark has different optical side bearings in
// light and dark. Both variants occupy the same 24 pt image box.
function ToolbarMark({ dark }: { dark: boolean }) {
  return (
    <svg
      className="ws-mark"
      aria-hidden="true"
      width="24"
      height="24"
      viewBox={dark ? '0 0 24 24' : '-0.77 0 25 24'}
      fill="none"
      stroke={dark ? 'white' : 'black'}
      strokeWidth="1.426"
      strokeLinejoin="round"
    >
      <path
        d="M6.33 11.46 9.38 5.135 A2.20 2.20 0 0 1 13.34 5.135 L19.46 17.68 A2.12 2.12 0 0 1 15.66 19.63 L11.38 10.69 9.84 13.82
      M16.48 11.47 Q17.64 10.17 18.02 8.32 A2.12 2.12 0 0 1 22.22 9.18 Q21.40 12.91 18.35 15.43
      M12.92 13.78 C9.92 14.51 6.45 12.70 5.54 10.52 A2.1 2.1 0 0 0 1.62 12.24 C3.64 16.39 9.45 19.34 14.73 17.49
      M4.42 15.55 3.24 17.71 A2.1 2.1 0 0 0 7.07 19.57 L8.08 17.61"
      />
    </svg>
  )
}

type Frame = { title: string; frame: ReturnType<typeof useWebUI> }
export function WebHeader({
  title,
  frame,
  raised = false,
  children,
}: Frame & { raised?: boolean; children?: ReactNode }) {
  const { narrow, expanded, drawer, show, search, reset, focusSearch, input, field } = frame
  const label = 'Search ' + title.toLowerCase()
  const exitButton = title === 'Settings' && narrow && expanded
  return (
    <header className="ws-header" data-raised={raised} inert={drawer}>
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
            <ToolbarMark dark={frame.dark} />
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
            {exitButton ? (
              <ArrowLeft size={20} />
            ) : title === 'Settings' ? (
              <SectionIcon section="search" />
            ) : (
              <Search size={17} strokeWidth={2.4} />
            )}
          </button>
          <input
            type={title !== 'Settings' ? 'search' : 'text'}
            aria-label={label}
            placeholder={label}
            ref={input}
            spellCheck={false}
            autoComplete="off"
            value={field.value}
            maxLength={frame.maxLength}
            onBlur={(e) => {
              if (!e.currentTarget.value) frame.expand(false)
            }}
            onCompositionStart={field.stop}
            onCompositionEnd={(e) => field.edit(e.currentTarget.value)}
            onChange={(e) =>
              field.edit(e.currentTarget.value, (e.nativeEvent as InputEvent).isComposing)
            }
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) {
                e.stopPropagation()
                return
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                e.stopPropagation()
                field.submit(e.currentTarget.value)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                reset()
                e.currentTarget.blur()
              }
            }}
          />
          {field.value && (
            <button
              className="ws-round"
              aria-label="Clear search"
              onClick={() => {
                field.edit('')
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
  const { drawer: open, narrow, root, show } = frame
  const surface = useRef<HTMLDivElement>(null)
  const [present, keep] = useState(false)
  const canceled = useRef(false)

  // A native modal would also block the Sidebar and other split panes.
  // Limit keyboard navigation and the backdrop to the current page.
  useLayoutEffect(() => {
    const panel = surface.current
    if (!narrow || !panel) {
      keep(false)
      return
    }
    if (open) {
      canceled.current = false
      keep(true)
      panel.querySelector('h1')?.focus({ preventScroll: true })
      return
    }
    let live = true
    // Reversing the transition is possible while the drawer is sliding.
    // With animations disabled getAnimations() is empty, so this still
    // removes the closed drawer without waiting for a transitionend.
    const slide = panel.getAnimations()
    void Promise.allSettled(slide.map((a) => a.finished)).then(() => {
      if (!live) return
      keep(false)
      const page = root.current
      if (!canceled.current || !page?.closest('.page-frame.visible')) return
      // With reduced motion the focused button can still own focus
      // until Chromium processes the change to inert at the next paint.
      const owner = document.activeElement
      if (owner !== document.body && !panel.contains(owner) && owner !== panel.previousElementSibling)
        return
      const target =
        page.querySelector<HTMLElement>('.ws-body[tabindex]') ??
        page.querySelector<HTMLElement>('.ws-header .ws-brand button')
      target?.focus({ preventScroll: true })
    })
    return () => {
      live = false
    }
  }, [open, narrow, root])
  if (!narrow || (!open && !present)) return null
  function dismiss() {
    canceled.current = true
    show(false)
  }
  return (
    <>
      <button
        tabIndex={-1}
        className="ws-backdrop"
        aria-label="Dismiss menu"
        inert={!open}
        onClick={dismiss}
      />
      <div
        className="ws-drawer"
        role="dialog"
        aria-label={title + ' menu'}
        aria-modal="true"
        ref={surface}
        inert={!open}
        onKeyDown={(e) => {
          if (e.defaultPrevented || e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            e.stopPropagation()
            e.preventDefault()
            dismiss()
          } else if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
            const items = [
              ...e.currentTarget.querySelectorAll<HTMLElement>('button,input,a[href],[tabindex]'),
            ].filter(
              (n) =>
                n.tabIndex >= 0 &&
                !n.matches(':disabled') &&
                !n.closest('[inert]') &&
                n.getClientRects().length,
            )
            const index = items.indexOf(document.activeElement as HTMLElement)
            if (
              !items.length ||
              index === -1 ||
              (e.shiftKey ? index === 0 : index === items.length - 1)
            ) {
              e.preventDefault()
              items.at(e.shiftKey ? -1 : 0)?.focus()
            }
          }
        }}
      >
        <div className="ws-drawer-title">
          <ToolbarMark dark={frame.dark} />
          <h1 tabIndex={-1}>{title}</h1>
        </div>
        {children}
      </div>
    </>
  )
}
