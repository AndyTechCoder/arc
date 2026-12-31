import { HistoryShield } from '../browser/HistoryShield'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Globe, Keyboard, Puzzle, Store } from 'lucide-react'
import type { Page, Profile } from '../../shared/types'
import type { ExtensionInfo } from '../../shared/bridge'
import { extensionsURL } from '../../shared/webUI'
import { current, get, useUI, present, request } from '../store'
import { guestAction, openURL, openWebUI } from '../browser/navigation'
import { useExtensions } from '../browser/Utility'
import { useWebUI, WebDrawer, WebHeader } from './WebUI'
import { editProfile } from './Rows'
import { ExtensionCard, ExtensionDetails, ExtensionSwitch } from './ExtensionCard'
import { ExtensionSites } from './ExtensionSites'
import { useExtensionViews } from './ExtensionViews'
import { ExtensionShortcuts } from './ExtensionShortcuts'
import { ExtensionDialog } from './ExtensionDialog'

type Props = { page: Page; view: string }
export function ExtensionsPage(props: Props) {
  const profile = useUI((s) => current(s).profile)
  const incognito = useUI((s) => s.options.mode === 'incognito')
  if (incognito)
    return (
      <div className="web-settings">
        <div className="ws-none">
          <h1>Extensions</h1>
          <p>Extensions are disabled in Incognito.</p>
        </div>
      </div>
    )
  return <Manager key={profile.id} {...props} profile={profile} />
}
function MissingExtension({ id, profile, back }: { id: string; profile: Profile; back: () => void }) {
  const [source, found] = useState<{ name: string; ticket: string } | null>()
  useEffect(() => {
    let live = true
    void request('extensionSwitchSource', { profileId: profile.id, id })
      .then((result) => {
        if (live) found(result ?? null)
      })
      .catch(() => {
        if (live) found(null)
      })
    return () => {
      live = false
    }
  }, [id, profile.id])
  if (source === undefined) return null
  return (
    <div className="ws-none ex-missing">
      {source ? (
        <>
          <Puzzle size={32} aria-hidden />
          <h2>
            <bdi>{source.name}</bdi>
          </h2>
          <p>
            This extension was in Arc. It isn’t installed in <bdi>{profile.name}</bdi>.
          </p>
          <button
            className="ws-button main"
            onClick={() =>
              present({
                kind: 'switchArc',
                extension: { id, profileId: profile.id, ticket: source.ticket },
              })
            }
          >
            View in saved switch
          </button>
        </>
      ) : (
        <p>Extension not found in this Profile.</p>
      )}
      <button className="ws-button" onClick={back}>
        Back to extensions
      </button>
    </div>
  )
}

function Manager({ page, view, profile }: Props & { profile: Profile }) {
  const { items, run, busy, error } = useExtensions(profile.id, true, true)
  const [dialog, ask] = useState<ExtensionInfo | 'pack'>()
  const [raised, raise] = useState(false)
  const body = useRef<HTMLElement>(null)
  const before = useRef<HTMLElement | null>(null)
  const frame = useWebUI(page, 1001, !!dialog)
  const { narrow, root, input, reload, drawer } = frame
  const query = frame.query.trim().toLowerCase()
  const dev = !!profile.extensionDeveloperMode
  const shortcuts = view === 'shortcuts'
  const sites = view === 'sitePermissions' || view === 'allSites'
  const details = !shortcuts && !sites && view !== 'list'
  const item = details ? items.find((item) => item.id === view) : undefined
  const filtered = items.filter(
    (item) =>
      !query ||
      item.name.toLowerCase().includes(query) ||
      (item.description ?? '').toLowerCase().includes(query) ||
      (dev && item.id.includes(query)),
  )
  function go(next: string) {
    frame.reset()
    if ((next === 'list' && (details || sites)) || (next === 'sitePermissions' && view === 'allSites')) {
      const history = get().webUIHistory[page.id]
      if (history?.entries[history.index - 1]?.url === extensionsURL(next)) {
        void guestAction('back', page)
        return
      }
    }
    openWebUI(page, extensionsURL(next))
  }
  function remove(ext: ExtensionInfo | 'pack') {
    before.current = document.activeElement as HTMLElement | null
    ask(ext)
  }
  const openStore = () => openURL('https://chromewebstore.google.com/category/extensions')
  useLayoutEffect(() => {
    body.current?.scrollTo(0, 0)
    raise(false)
    if (current().page?.id !== page.id || get().panel || !get().focused) return
    if (details || sites)
      body.current
        ?.querySelector<HTMLButtonElement>('.ex-detail-title button')
        ?.focus({ preventScroll: true })
    else if ((root.current?.clientWidth ?? 0) > 1000) input.current?.focus({ preventScroll: true })
    else if (!query) root.current?.focus({ preventScroll: true })
  }, [page.id, view, reload])
  const optionsTarget = page.url.endsWith('#options')
  const optionsAvailable = !!item?.options && !item.disabled
  useLayoutEffect(() => {
    const main = body.current
    if (!main || !item) return
    if (optionsTarget && !optionsAvailable) {
      main.scrollTop = 0
      return
    }
    const label = optionsTarget
      ? 'Extension options'
      : page.url.endsWith('#permissions')
        ? 'Permissions'
        : undefined
    if (!label) return
    const target = main.querySelector<HTMLElement>('[data-section="' + label + '"]')
    if (target) main.scrollTop += target.getBoundingClientRect().top - main.getBoundingClientRect().top
  }, [item?.id, page.url, reload, optionsTarget, optionsAvailable])
  useLayoutEffect(() => {
    if (dialog) return
    if (before.current?.isConnected) before.current.focus({ preventScroll: true })
    before.current = null
  }, [dialog])
  useEffect(() => {
    if (reload) {
      frame.reset()
      run('list')
    }
  }, [reload])
  useEffect(() => {
    if (query && details) openWebUI(page, extensionsURL())
    body.current?.scrollTo(0, 0)
  }, [query])
  const menu = (
    <nav aria-label="Extension sections" className="ws-nav ex-nav">
      <button aria-current={!shortcuts && !sites ? 'page' : undefined} onClick={() => go('list')}>
        <Puzzle size={19} />
        My extensions
      </button>
      {(sites || dev) && (
        <button aria-current={sites ? 'page' : undefined} onClick={() => go('sitePermissions')}>
          <Globe size={19} />
          Site permissions
        </button>
      )}
      <button aria-current={shortcuts ? 'page' : undefined} onClick={() => go('shortcuts')}>
        <Keyboard size={19} />
        Keyboard shortcuts
      </button>
      <hr />
      <div className="ex-store">
        <Store size={19} />
        <span>
          Discover more extensions and themes on the{' '}
          <a
            className="ws-link"
            href="https://chromewebstore.google.com/category/extensions"
            onClick={(e) => {
              e.preventDefault()
              openStore()
            }}
          >
            Chrome Web Store
          </a>
        </span>
      </div>
    </nav>
  )
  const views = useExtensionViews(profile.id, dev)
  const shared = { profile, busy, run, remove, go, views }
  return (
    <div
      ref={root}
      className="web-settings web-extensions"
      tabIndex={-1}
      data-view={view}
      data-dev={dev}
      data-compact={narrow}
      data-dark={frame.dark}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return
        if (dialog) ask(undefined)
        else if (drawer) frame.show(false)
        else if (frame.expanded || frame.query) frame.reset()
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <HistoryShield />
      <div className="ex-area" inert={!!dialog || drawer}>
        <WebHeader title="Extensions" frame={frame} raised={!dev && (raised || details)}>
          <ExtensionSwitch
            label="Developer mode"
            value={dev}
            toggle={() =>
              editProfile(profile.id, (p) => {
                p.extensionDeveloperMode = !dev
              })
            }
          >
            <span>Developer mode</span>
          </ExtensionSwitch>
        </WebHeader>
        <div className="ex-dev" data-raised={raised || details} inert={!dev}>
          <button className="ws-button" disabled={busy} onClick={() => run('add')}>
            Load unpacked
          </button>
          <button className="ws-button" disabled={busy} onClick={() => remove('pack')}>
            Pack extension
          </button>
          <button className="ws-button" disabled={busy} onClick={() => run('update')}>
            Update
          </button>
        </div>
        <div className="ws-body">
          {!narrow && menu}
          <main
            ref={body}
            onScroll={(e) => raise(e.currentTarget.scrollTop > 0)}
            aria-label="Extensions"
          >
            {error && (
              <p className="ex-error" role="alert">
                {error}
              </p>
            )}
            {sites ? (
              <ExtensionSites
                key={view}
                items={items}
                allSites={view === 'allSites'}
                query={query}
                go={go}
              />
            ) : shortcuts ? (
              <ExtensionShortcuts items={items} profile={profile} query={query} />
            ) : details ? (
              item ? (
                <ExtensionDetails {...shared} key={item.id} item={item} optionsTarget={optionsTarget} />
              ) : (
                !busy && (
                  <MissingExtension key={view} id={view} profile={profile} back={() => go('list')} />
                )
              )
            ) : !filtered.length ? (
              !busy && (
                <div className="ex-empty" role="status">
                  {query ? (
                    'No search results found'
                  ) : (
                    <>
                      Find extensions and themes in the{' '}
                      <a
                        className="ws-link"
                        href="https://chromewebstore.google.com/category/extensions"
                        onClick={(e) => {
                          e.preventDefault()
                          openStore()
                        }}
                      >
                        Chrome Web Store
                      </a>
                    </>
                  )}
                </div>
              )
            ) : (
              <div className="ex-list">
                <div className="ex-list-heading">
                  <h2>All Extensions</h2>
                  <ExtensionSwitch
                    label="Pin new extensions to Toolbar"
                    value={!!profile.pinNewExtensions}
                    toggle={() =>
                      editProfile(profile.id, (p) => {
                        p.pinNewExtensions = !p.pinNewExtensions
                      })
                    }
                  >
                    Pin new extensions to Toolbar
                  </ExtensionSwitch>
                </div>
                <div className="ex-grid">
                  {filtered.map((item) => (
                    <ExtensionCard key={item.id} {...shared} item={item} />
                  ))}
                </div>
              </div>
            )}
          </main>
        </div>
      </div>
      <WebDrawer title="Extensions" frame={frame}>
        {menu}
      </WebDrawer>
      {dialog && (
        <ExtensionDialog
          content={dialog}
          close={() => ask(undefined)}
          remove={() => {
            if (dialog === 'pack') return
            ask(undefined)
            run('remove', dialog.id)
            if (details) go('list')
          }}
        />
      )}
    </div>
  )
}
