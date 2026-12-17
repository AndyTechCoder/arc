import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { ArrowLeft, ExternalLink, History, LaptopMinimal, List, Route, Trash2 } from 'lucide-react'
import type { Page } from '../../shared/types'
import { historyURL, type HistoryView } from '../../shared/webUI'
import { hostOf } from '../../shared/urls'
import { toggleVisits, visitGroups, visitKey, type Visit } from '../../shared/visits'
import { current, get, notifyError, present, request, useUI } from '../store'
import { openURL, openWebUI } from '../browser/navigation'
import { useWebUI, WebDrawer, WebHeader } from './WebUI'
import { useHistoryData } from './historyData'
import { HistoryItem, VisitActions, type VisitMenu } from './HistoryItem'
import { ConfirmVisits, openVisits, SelectedHeader, type HistoryConfirmation } from './HistorySelection'

export function HistoryPage({ page, view }: { page: Page; view: HistoryView }) {
  const profileId = useUI((s) => current(s).profile.id)
  return <ProfileHistory key={profileId} page={page} view={view} profileId={profileId} />
}

function ProfileHistory({
  page,
  view,
  profileId,
}: {
  page: Page
  view: HistoryView
  profileId: string
}) {
  const opener = useUI((s) => current(s).tab?.id)
  const privateWindow = useUI((s) => s.options.mode === 'incognito')
  const [menu, openMenu] = useState<VisitMenu>()
  const [prompt, setPrompt] = useState<HistoryConfirmation>()
  const returnTo = useRef<HTMLElement | null>(null)
  function ask(next: HistoryConfirmation | undefined) {
    if (next) returnTo.current = document.activeElement as HTMLElement | null
    setPrompt(next)
  }
  useLayoutEffect(() => {
    if (!prompt && returnTo.current) {
      if (returnTo.current.isConnected) returnTo.current.focus({ preventScroll: true })
      returnTo.current = null
    }
  }, [prompt])
  const [selection, select] = useState(new Set<string>())
  const anchor = useRef<string>(undefined)
  const body = useRef<HTMLElement>(null)
  const frame = useWebUI(page, 1024, !!prompt || !!menu, () => {
    clear()
    if (view === 'syncedTabs') openWebUI(page, historyURL('date'))
  })
  const { root, query, narrow, drawer, reload, input, reset, dark } = frame
  const text = query.trim()
  const [filter, restrict] = useState<string>()
  const site = filter && text === filter ? filter : undefined
  const synced = view === 'syncedTabs'
  const { entries, total, loading, sentinel } = useHistoryData(profileId, text, site, reload, !synced)
  const groups = useMemo(
    () => visitGroups(entries, view === 'grouped', text, total),
    [entries, view, text, total],
  )
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups])
  const selected = rows.filter((v) => selection.has(visitKey(v)))
  const closeMenu = useCallback(() => openMenu(undefined), [])
  function clear() {
    anchor.current = undefined
    select(new Set())
  }
  function go(destination: HistoryView) {
    frame.show(false)
    if (destination === 'syncedTabs' || synced) reset()
    openWebUI(page, historyURL(destination))
  }
  function forget(items: Visit[]) {
    void request('forgetVisits', {
      profileId,
      rows: items.map(({ url, firstVisit, lastVisit }) => ({ url, firstVisit, lastVisit })),
    })
      .then(clear)
      .catch(notifyError)
  }
  function open(items: Visit[]) {
    if (items.length > 15) ask({ kind: 'open', rows: items })
    else {
      clear()
      openVisits(items)
    }
  }
  function toggle(row: Visit, shift: boolean) {
    const key = visitKey(row)
    select(toggleVisits(selection, rows, key, shift ? anchor.current : undefined))
    anchor.current = key
  }
  useLayoutEffect(() => {
    clear()
    ask(undefined)
    closeMenu()
    body.current?.scrollTo(0, 0)
    if (text !== filter) restrict(undefined)
  }, [text, view, reload])
  useLayoutEffect(() => {
    if (current().page?.id !== page.id || get().panel || !get().focused) return
    if ((root.current?.clientWidth ?? 0) >= 1024) input.current?.focus({ preventScroll: true })
    else root.current?.focus({ preventScroll: true })
  }, [page.id, reload])
  useEffect(
    () =>
      window.arc.on('historyChanged', (id) => {
        if (id === profileId) {
          closeMenu()
          clear()
          ask(undefined)
        }
      }),
    [profileId, closeMenu],
  )

  function key(e: KeyboardEvent) {
    if (e.defaultPrevented || e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      if (prompt) ask(undefined)
      else if (menu) {
        menu.button.focus({ preventScroll: true })
        closeMenu()
      } else if (drawer) frame.show(false)
      else if (selected.length) clear()
      else if (query || frame.expanded) reset()
      else return
    } else if (prompt || menu || drawer || synced || e.target instanceof HTMLInputElement) return
    else if (e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey)) {
      if (selected.length === rows.length) clear()
      else select(new Set(rows.map(visitKey)))
    } else if (selected.length && (e.key === 'Delete' || e.key === 'Backspace'))
      ask({ kind: 'delete', rows: selected })
    else return
    e.preventDefault()
    e.stopPropagation()
  }

  const navigation = (
    <nav className="ws-nav wh-nav" aria-label="History sections">
      <button
        aria-current={!synced && !text ? 'page' : undefined}
        onClick={() => {
          reset()
          go('date')
        }}
      >
        <History size={19} />
        Arc history
      </button>
      <button aria-current={synced ? 'page' : undefined} onClick={() => go('syncedTabs')}>
        <LaptopMinimal size={19} />
        Tabs from other devices
      </button>
      <button
        onClick={() => {
          frame.show(false)
          if (privateWindow) present({ kind: 'clearData', profileId })
          else openURL('arc://settings/clearBrowserData')
        }}
      >
        <Trash2 size={19} />
        Delete browsing data
        <ExternalLink size={17} />
      </button>
    </nav>
  )
  return (
    <div
      className="web-settings web-history"
      ref={root}
      data-dark={dark}
      data-compact={narrow}
      data-view={view}
      tabIndex={-1}
      onKeyDown={key}
    >
      <div className="history-swipe" aria-hidden="true">
        <ArrowLeft size={22} strokeWidth={2.25} />
      </div>
      <div className="wh-area" inert={!!prompt || drawer}>
        {selected.length ? (
          <SelectedHeader
            count={selected.length}
            clear={clear}
            open={() => open(selected)}
            remove={() => ask({ kind: 'delete', rows: selected })}
          />
        ) : (
          <WebHeader title="History" frame={frame} />
        )}
        <div className="ws-body">
          {!narrow && navigation}
          <div className="wh-content">
            {!synced && (
              <div role="tablist" aria-label="View history" className="wh-tabs">
                {(['date', 'grouped'] as const).map((name) => {
                  const active = view === name
                  const Icon = name === 'date' ? List : Route
                  return (
                    <button
                      key={name}
                      role="tab"
                      tabIndex={active ? 0 : -1}
                      aria-selected={active}
                      onClick={() => go(name)}
                      onKeyDown={(e) => {
                        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                        e.preventDefault()
                        go(name === 'date' ? 'grouped' : 'date')
                        const el = e.currentTarget.parentElement!
                        requestAnimationFrame(() =>
                          el.querySelector<HTMLButtonElement>('[aria-selected=true]')?.focus(),
                        )
                      }}
                    >
                      <Icon size={18} />
                      {name === 'date' ? 'By date' : 'By group'}
                    </button>
                  )
                })}
              </div>
            )}
            <main ref={body} onScroll={closeMenu} aria-label="History">
              {synced ? (
                <div className="wh-empty">
                  <LaptopMinimal size={36} />
                  <p>Arc Rebuilt keeps your tabs on this device.</p>
                  <button className="ws-button" onClick={() => present({ kind: 'import' })}>
                    Import tabs from another browser…
                  </button>
                </div>
              ) : (
                <>
                  {!loading && !rows.length && (
                    <p className="wh-empty" role="status">
                      {text
                        ? 'No search results'
                        : view === 'grouped'
                          ? 'No results'
                          : 'Your browsing history appears here'}
                    </p>
                  )}
                  {groups.map((group) => (
                    <section className="wh-card" key={group.label}>
                      <h2 dir="auto">{group.label}</h2>
                      <div role="grid" aria-label={group.label}>
                        {group.rows.map((row) => {
                          const id = visitKey(row)
                          return (
                            <HistoryItem
                              key={id}
                              row={row}
                              query={text}
                              checked={selection.has(id)}
                              grouped={view === 'grouped'}
                              selecting={!!selected.length}
                              toggle={(shift) => toggle(row, shift)}
                              opener={opener}
                              openMenu={(button) => openMenu({ row, button })}
                            />
                          )
                        })}
                      </div>
                    </section>
                  ))}
                  <div ref={sentinel} className="wh-sentinel" aria-hidden="true" />
                </>
              )}
            </main>
          </div>
        </div>
      </div>
      <WebDrawer title="History" frame={frame}>
        {navigation}
      </WebDrawer>
      {menu && (
        <VisitActions
          target={menu}
          close={closeMenu}
          more={() => {
            const host = hostOf(menu.row.url)
            closeMenu()
            clear()
            restrict(host)
            frame.setQuery(host)
            frame.focusSearch()
          }}
          forget={() => {
            closeMenu()
            forget([menu.row])
          }}
        />
      )}
      {prompt && (
        <ConfirmVisits
          prompt={prompt}
          close={() => ask(undefined)}
          confirm={() => {
            ask(undefined)
            if (prompt.kind === 'delete') forget(prompt.rows)
            else {
              clear()
              openVisits(prompt.rows)
            }
          }}
        />
      )}
    </div>
  )
}
