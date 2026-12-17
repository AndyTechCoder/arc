import { useEffect, useRef, useState, type MouseEvent } from 'react'
import {
  ArrowUpRight,
  Camera,
  Quote,
  ChevronDown,
  Columns2,
  Crosshair,
  Ellipsis,
  RefreshCw,
  Globe,
  Link,
  LockKeyhole,
  LockKeyholeOpen,
  PanelLeftOpen,
  Puzzle,
  Scan,
  Search,
  SquareTerminal,
  X,
} from 'lucide-react'
import { watchHistorySwipe } from '../../shared/historySwipe'
import { swipeHistory } from './historySwipe'
import type { HistoryEntry, Page, Profile } from '../../shared/types'
import { TranslationButton } from './Translation'
import { translationAvailable } from './translate'
import { shareQuote } from './quote'
import { permitsQuote } from '../../shared/quotes'
import { cleanURL, displayURL, isLocal, navigateTo, webURL } from '../../shared/urls'
import { activePage, backToReferrer, findPage, titleOf } from '../../shared/workspace'
import { current, get, pageById, dismiss, present, request, toast, update, useUI } from '../store'
import { NARROW_WIDTH } from '../../shared/sidebar'
import {
  chooseReload,
  developer,
  ignoresCache,
  openControl,
  orderedExtensions,
  pinExtension,
  runExtension,
} from './site'
import { keyFor } from '../../shared/commands'
import { useExtensions } from './Utility'
import {
  BackIcon,
  ForwardIcon,
  IgnoreCacheIcon,
  ReloadIcon,
  SidebarIcon,
  SiteIcon,
} from '../common/Icons'
import { IconButton, Lights, Keys, Popover } from '../common/Controls'
import {
  changeActivePage,
  guestAction,
  openBar,
  openURL,
  promote,
  replacePage,
  focusContent,
} from './navigation'
import { copyPages, execute } from './actions'
import { CopyButton } from './CopyButton'

function activate(p?: Page) {
  if (!p) return
  update((s) => {
    const found = findPage(s.data, p.id)
    if (found) changeActivePage(s, found.tab, p.id)
  })
}

function Direction({ page, forward = false }: { page?: Page; forward?: boolean }) {
  const status = useUI((s) => page && s.awake[page.id])
  const pressed = useRef(false)
  const timer = useRef(0)
  const parent = useUI((s) =>
    page && !forward ? backToReferrer(s.data, page.id, s.spaceId) : undefined,
  )
  const little = useUI((s) => !!page && s.little?.id === page.id)
  const enabled = forward ? status?.forward : status?.back || !!parent || little
  const op = forward ? 'forward' : 'back'
  const Icon = forward ? ForwardIcon : BackIcon
  async function history(point: { x: number; y: number }, tab = false) {
    const stack = await guestAction('history', page)
    if (!stack || typeof stack !== 'object') return
    const { entries: list, index } = stack
    if (tab) {
      const item = list[index + (forward ? 1 : -1)]
      if (item) openURL(item.url, { title: item.title })
      else if (parent) openURL(activePage(parent).url, { title: titleOf(parent) })
      return
    }
    const id = await request('menu', {
      point,
      items: [
        ...list
          .map(({ title, url }, i) => ({ id: String(i), label: title || url, checked: i === index }))
          .reverse(),
        ...(parent && !index ? [{}, { id: 'referrer', label: titleOf(parent) }] : []),
      ],
    })
    if (id === 'referrer') void guestAction('back', page)
    else if (id) void guestAction('restore', page, Number(id))
  }
  function point(e: MouseEvent) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: rect.left, y: rect.bottom }
  }
  return (
    <IconButton
      label={forward ? 'Forward' : 'Back'}
      action={op}
      disabled={!enabled}
      onContextMenu={(e) => {
        e.preventDefault()
        void history(point(e))
      }}
      onPointerDown={(e) => {
        pressed.current = false
        const p = point(e)
        if (e.button === 0)
          timer.current = window.setTimeout(() => {
            pressed.current = true
            void history(p)
          }, 480)
      }}
      onPointerUp={() => clearTimeout(timer.current)}
      onPointerLeave={() => clearTimeout(timer.current)}
      onAuxClick={(e) => {
        if (e.button === 1) void history(point(e), true)
      }}
      onClick={(e) => {
        activate(page)
        if (pressed.current) return
        if (e.metaKey || e.ctrlKey) void history(point(e), true)
        else void guestAction(op, page)
      }}
    >
      <Icon size={19} />
    </IconButton>
  )
}

function Refresh({ page }: { page?: Page }) {
  const status = useUI((s) => page && s.awake[page.id])
  const dev = useUI((s) => s.options.mode !== 'little' && page && developer(page, s))
  const force = useUI((s) => page && ignoresCache(page, s))
  const bindings = useUI((s) => s.data.settings.shortcuts)
  const [shown, setShown] = useState(false)
  async function choose(e: MouseEvent<HTMLButtonElement>) {
    if (!page) return
    activate(page)
    const r = e.currentTarget.getBoundingClientRect()
    setShown(true)
    const result = await request('menu', {
      items: [
        { label: 'Reload', id: 'reload', checked: !force, key: keyFor('reload', bindings) },
        {
          label: 'Refresh (Ignore Cache)',
          id: 'forceReload',
          checked: !!force,
          key: keyFor('forceReload', bindings),
        },
        {},
        {
          label: 'Clear Cookies and Refresh',
          id: 'clearSiteCookies',
          key: keyFor('clearSiteCookies', bindings),
        },
      ],
      point: { x: r.left + 4, y: r.top + 18 },
    }).finally(() => setShown(false))
    if (!result || current().page?.id !== page.id || current().page?.url !== page.url) return
    if (result === 'reload' || result === 'forceReload') chooseReload(page, result === 'forceReload')
    execute(result)
  }
  const Glyph = force ? IgnoreCacheIcon : ReloadIcon
  const main = (
    <IconButton
      label={status?.loading ? 'Stop Loading' : 'Reload'}
      disabled={!status}
      className="refresh-button"
      data-ignore-cache={force || undefined}
      data-tip={status?.loading ? 'Stop Loading' : force ? 'Refresh (Ignore Cache)' : 'Reload'}
      action={status?.loading ? 'stop' : 'reload'}
      onClick={(e) => {
        activate(page)
        void guestAction(status?.loading ? 'stop' : e.shiftKey ? 'hardReload' : 'reload', page)
      }}
    >
      {status?.loading ? <X size={17} strokeWidth={2.4} /> : <Glyph size={19} />}
    </IconButton>
  )
  if (!dev) return main
  return (
    <div className="dev-refresh">
      {main}
      <IconButton
        label="Reload Options"
        aria-haspopup="menu"
        aria-expanded={shown}
        onClick={(e) => void choose(e)}
      >
        <ChevronDown size={12} strokeWidth={2.25} />
      </IconButton>
    </div>
  )
}

export function NavControls({ page, narrow = false }: { page?: Page; narrow?: boolean }) {
  const more = useUI((s) => s.panel?.kind === 'sidebarMenu')
  return (
    <div className="nav-controls">
      <Direction page={page} />
      <Direction page={page} forward />
      {narrow ? (
        <IconButton
          label="Sidebar Options"
          aria-expanded={more}
          onClick={(e) => present({ kind: 'sidebarMenu' }, e.currentTarget)}
        >
          {more ? <X size={17} /> : <Ellipsis size={18} />}
        </IconButton>
      ) : (
        <Refresh page={page} />
      )}
    </div>
  )
}

export function SidebarMenu() {
  const s = useUI()
  const { page, status, profile } = current(s)
  const a = s.anchor
  const dev = page && developer(page, s)
  const point = a && { x: a.x + a.width / 2 - 100, y: a.y + a.height + 16 }
  async function clear() {
    dismiss()
    const origin = page && webURL(page.url)?.origin
    if (!origin) return
    await request('clear', { profileId: profile.id, origin, kinds: ['cookiesOnly'] })
    toast('Cookies cleared')
    void guestAction('reload', page)
  }
  return (
    <Popover className="sidebar-options" width={200} height={dev ? 176 : 96} point={point}>
      <button disabled={!status} onClick={() => execute('reload')}>
        <ReloadIcon size={18} />
        Reload
        <Keys action="reload" />
      </button>
      {dev && (
        <>
          <button disabled={!status} onClick={() => execute('forceReload')}>
            <RefreshCw size={16} />
            Force Reload
            <Keys action="forceReload" />
          </button>
          <button disabled={!status} onClick={() => void clear()}>
            <RefreshCw size={16} />
            Clear Cookies
          </button>
        </>
      )}
      <button onClick={() => execute('sidebar')}>
        <SidebarIcon size={19} />
        Toggle Sidebar
        <Keys action="sidebar" />
      </button>
    </Popover>
  )
}

export function WindowHeader() {
  const s = useUI()
  const { page } = current(s)
  return (
    <div className={'window-header' + (s.layout.sidebarWidth < NARROW_WIDTH ? ' narrow' : '')}>
      {!s.fullscreen && !s.mediaFullscreen && <Lights custom={s.edge} />}
      {(s.layout.sidebarWidth >= NARROW_WIDTH ||
        (s.layout.toolbar && !(page && developer(page, s)))) && (
        <IconButton
          action="sidebar"
          label={s.layout.sidebarHidden || s.mediaFullscreen ? 'Show Sidebar' : 'Hide Sidebar'}
          className="sidebar-button"
          onClick={() => execute('sidebar')}
        >
          <SidebarIcon size={19} />
        </IconButton>
      )}
      {(!s.layout.toolbar || (page && developer(page, s))) && (
        <NavControls page={page} narrow={s.layout.sidebarWidth < NARROW_WIDTH} />
      )}
    </div>
  )
}

async function addressMenu(page?: Page, toolbar = false, compact = false) {
  activate(page)
  const s = get()
  const web = page && webURL(page.url)
  const ready = !!web && !!s.awake[page!.id]?.hasDocument
  const action = await request('menu', {
    items: [
      { label: 'Copy URL', id: 'copy', disabled: !web },
      {
        label: 'Share',
        shareURL: web ? cleanURL(web.href) : undefined,
        disabled: !web,
        submenu: [
          { label: 'Copy Link', id: 'copy' },
          { label: 'Copy Link as Markdown', id: 'markdown' },
        ],
      },
      { label: 'Capture…', id: 'capture', disabled: !ready },
      { label: 'Capture Full Page', id: 'captureFull', disabled: !ready },
      {},
      ...(!compact
        ? [
            {
              label: toolbar ? 'Show in Sidebar' : 'Show as Toolbar',
              id: 'toolbar',
              disabled: (current(s).tab?.pages.length ?? 0) > 1,
            },
          ]
        : []),
      ...(toolbar || compact
        ? [{ label: 'Show Full URL', checked: s.data.settings.fullURL, id: 'fullURL' }]
        : []),
      { label: 'Enable Shared Quotes', id: 'quotes', checked: s.data.settings.sharedQuotes },
    ],
  })
  if (!action) return
  if (action === 'fullURL' || action === 'quotes') {
    const key = action === 'quotes' ? 'sharedQuotes' : 'fullURL'
    update((d) => {
      d.data.settings[key] = !d.data.settings[key]
    })
    return
  }
  if (page && pageById(get(), page.id)?.url !== page.url) return
  if ((action === 'copy' || action === 'markdown') && page) void copyPages([page], action)
  else execute(action)
}

function QuoteButton({ page }: { page: Page }) {
  return (
    <button
      aria-label="Share Quote"
      className="share-quote"
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => void shareQuote(page)}
    >
      <Quote size={13} fill="currentColor" strokeWidth={1.45} />
      <span>Share Quote</span>
    </button>
  )
}

export function Address({ page, wide = false }: { page?: Page; wide?: boolean }) {
  const s = useUI()
  const status = page && s.awake[page.id]
  const internal = page?.url.startsWith('arc://')
  const label = !page
    ? wide
      ? 'Search or Enter URL…'
      : 'Search...'
    : status?.loading && !status.hasDocument && page.title === displayURL(page.url)
      ? 'about:blank'
      : internal
        ? page.title
        : wide && (s.data.settings.fullURL || page.developer || isLocal(page.url))
          ? page.url
          : displayURL(page.url)
  function edit() {
    activate(page)
    openBar(page ? 'location' : 'new', undefined, undefined, undefined, !wide)
  }
  const quoting = !!(page && status?.highlight && s.data.settings.sharedQuotes && permitsQuote(page.url))
  return (
    <div
      className={
        'address' +
        (quoting ? ' quoting' : '') +
        (!wide && !quoting && translationAvailable(s, page) ? ' translatable' : '') +
        (wide ? ' wide' : '') +
        (status?.loading ? ' loading' : '') +
        (!page ? ' empty' : '')
      }
      onContextMenu={(e) => {
        e.preventDefault()
        void addressMenu(page, false, wide)
      }}
    >
      <button
        className="address-body"
        aria-label="Edit URL"
        data-tip={page?.title || page?.url}
        data-tip-cursor
        onClick={edit}
      >
        {!page &&
          (wide ? (
            <Search size={14} strokeWidth={2.1} />
          ) : (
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
          ))}
        <span dir="ltr">{label}</span>
      </button>
      {page && !wide && !quoting && (
        <TranslationButton sidebar activate={() => activate(page)} page={page} />
      )}
      {page && quoting && <QuoteButton page={page} />}
      {page && !internal && (
        <div className="url-actions">
          {!wide && (
            <IconButton
              label="Take a Capture"
              action="capture"
              className="camera"
              onClick={() => {
                activate(page)
                execute('capture')
              }}
            >
              <Camera size={15} />
            </IconButton>
          )}
          {wide ? (
            <IconButton label="Copy URL" action="copy" onClick={() => void copyPages([page])}>
              <Link size={15} strokeWidth={2.1} />
            </IconButton>
          ) : (
            <CopyButton page={page} sidebar />
          )}
          <IconButton
            label="Site Control Center"
            className={'site-trigger ' + (s.panel?.kind === 'site' ? 'active' : '')}
            onClick={(e) => {
              activate(page)
              present({ kind: 'site' }, e.currentTarget)
            }}
          >
            <SiteIcon size={17} />
          </IconButton>
        </div>
      )}
    </div>
  )
}

function PinnedButtons({ profile }: { profile: Profile }) {
  const { items } = useExtensions(profile.id)
  return (
    <div className="bar-pins">
      {orderedExtensions(profile, items)
        .filter((e) => profile.pinnedExtensions?.includes(e.id))
        .map((item) => (
          <IconButton
            label={item.name}
            key={item.id}
            onContextMenu={(e) => {
              e.preventDefault()
              void request('menu', {
                items: [
                  { id: 'unpin', label: 'Unpin from Toolbar' },
                  { id: 'extensions', label: 'Manage Extensions…' },
                ],
              }).then((action) => {
                if (action === 'unpin') pinExtension(profile.id, item.id)
                else if (action) execute(action)
              })
            }}
            onClick={() => runExtension(profile.id, item)}
          >
            {item.icon ? <img src={item.icon} alt="" width={16} height={16} /> : <Puzzle size={16} />}
          </IconButton>
        ))}
    </div>
  )
}

function DeveloperAddress({ page, profile }: { page: Page; profile: Profile }) {
  const overlay = useUI((s) => s.panel?.kind === 'bar' && s.panel.placement === 'developer')
  const [text, edit] = useState<string>()
  const [rows, list] = useState<HistoryEntry[]>([])
  const [highlight, choose] = useState(-1)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (text === undefined || text === page.url) {
      list([])
      return
    }
    let closed = false
    void request('history', { profileId: profile.id, query: text, limit: 7, ranked: true }).then(
      (entries) => {
        if (!closed) list(entries.filter((entry) => entry.url !== text))
      },
    )
    return () => {
      closed = true
    }
  }, [text, page.url, profile.id])
  function submit(value: string) {
    const next = navigateTo(value, profile)
    if (!next) return
    field.current?.blur()
    if (current().page?.id === page.id) openURL(next, { replace: true })
    else replacePage(page.id, next)
    focusContent()
  }
  return (
    <div className="dev-field" aria-hidden={overlay}>
      <input
        ref={field}
        role="combobox"
        aria-label="Developer URL"
        aria-expanded={rows.length > 0}
        aria-autocomplete="list"
        spellCheck="false"
        autoComplete="off"
        value={text ?? page.url}
        onFocus={(e) => {
          edit(page.url)
          e.currentTarget.select()
          choose(-1)
        }}
        onBlur={(e) => {
          edit(undefined)
          choose(-1)
          list([])
          e.currentTarget.scrollLeft = 0
        }}
        onChange={(e) => {
          edit(e.target.value)
          choose(-1)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (['ArrowDown', 'ArrowUp', 'Escape', 'Enter'].includes(e.key)) {
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Escape') {
              e.currentTarget.blur()
              focusContent()
            } else if (e.key === 'Enter') submit(rows[highlight]?.url ?? e.currentTarget.value)
            else
              choose(
                Math.min(rows.length - 1, Math.max(-1, highlight + (e.key === 'ArrowDown' ? 1 : -1))),
              )
          }
        }}
      />
      {!!rows.length && (
        <div role="listbox" className="dev-results">
          {rows.map((entry, i) => (
            <button
              role="option"
              aria-selected={highlight === i}
              key={entry.url}
              onMouseEnter={() => choose(i)}
              onMouseDown={(e) => {
                e.preventDefault()
                submit(entry.url)
              }}
            >
              <span className="truncate">{entry.url}</span>
              <small className="truncate">{entry.title}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function BarAddress({ page, peek = false }: { page: Page; peek?: boolean }) {
  const full = useUI((s) => s.data.settings.fullURL)
  const parsed = webURL(page.url)
  const tail =
    parsed && (peek || full)
      ? (parsed.pathname === '/' ? '' : parsed.pathname) + parsed.search + parsed.hash
      : ''
  const quoting = useUI(
    (s) => !!(s.data.settings.sharedQuotes && s.awake[page.id]?.highlight && permitsQuote(page.url)),
  )
  return (
    <div
      className="toolbar-address"
      onContextMenu={(e) => {
        e.preventDefault()
        void addressMenu(page, true, peek)
      }}
    >
      {quoting && <QuoteButton page={page} />}
      <CopyButton page={page} />
      <button
        className="toolbar-url"
        aria-label="Edit URL"
        data-tip={page.title || page.url}
        data-tip-cursor
        onClick={() => openBar('location')}
      >
        <span className="truncate">
          {parsed ? displayURL(page.url) : page.title}
          <span>{tail}</span>
        </span>
      </button>
    </div>
  )
}

export function PeekToolbar({ page }: { page: Page }) {
  return (
    <div className="page-toolbar peek-toolbar">
      <div className="toolbar-left">
        <NavControls page={page} />
      </div>
      <BarAddress page={page} peek />
      <div className="toolbar-right" />
    </div>
  )
}

export function PageToolbar({
  page,
  dev = false,
  split,
}: {
  page: Page
  dev?: boolean
  split: boolean
}) {
  const s = useUI()
  const runtime = s.awake[page.id]
  const profile = s.data.profiles.find((p) => p.id === runtime?.profileId) ?? current(s).profile
  const color = runtime?.color
  const pins = profile.pinnedExtensions?.length ? <PinnedButtons profile={profile} /> : null
  const site = (e: MouseEvent) => present({ kind: 'site' }, e.currentTarget)
  const options = (
    <IconButton
      label="Split View Menu"
      className="bar-split"
      onClick={(e) => present({ kind: 'developer' }, e.currentTarget)}
    >
      <Columns2 size={16} />
    </IconButton>
  )
  const close = split && (
    <IconButton
      label="Close Split View Pane"
      action="removePane"
      className="close-split"
      onClick={() => execute('removePane')}
    >
      <X size={16} />
    </IconButton>
  )
  const secure = page.url.startsWith('https:') && !runtime?.error
  const Lock = secure ? LockKeyhole : LockKeyholeOpen
  if (dev)
    return (
      <div className="page-toolbar dev-toolbar">
        <IconButton
          label="Site Settings"
          className="site-trigger"
          onClick={() => {
            activate(page)
            openControl()
          }}
        >
          <Lock size={15} />
        </IconButton>
        <DeveloperAddress page={page} profile={profile} />
        {runtime?.highlight && get().data.settings.sharedQuotes && permitsQuote(page.url) && (
          <QuoteButton page={page} />
        )}
        <IconButton label="Copy Link" action="copy" onClick={() => void copyPages([page])}>
          <Link size={16} />
        </IconButton>
        <i className="dev-rule capture-tools" />
        <IconButton
          label="Capture Window"
          className="capture-tools"
          onClick={(e) => present({ kind: 'capture', mode: 'portrait' }, e.currentTarget)}
        >
          <Camera size={17} />
        </IconButton>
        <IconButton label="Capture" className="capture-tools" onClick={() => execute('capture')}>
          <Scan size={16} />
        </IconButton>
        <i className="dev-rule dev-tools" />
        <IconButton
          label="Toggle Console"
          className="dev-tools"
          action="console"
          onClick={() => execute('console')}
        >
          <SquareTerminal size={16} />
        </IconButton>
        <IconButton
          label="Toggle Network Panel"
          className="dev-tools"
          onClick={() => execute('network')}
        >
          <Globe size={16} />
        </IconButton>
        <IconButton
          label="Inspect Element"
          className="dev-tools"
          action="inspect"
          onClick={() => execute('inspect')}
        >
          <Crosshair size={16} />
        </IconButton>
        <i className="dev-rule dev-tools" />
        <TranslationButton page={page} activate={() => activate(page)} />
        <IconButton label="Extensions Menu" className="ext-menu" onClick={site}>
          <Puzzle size={16} />
        </IconButton>
        {pins}
        {options}
        {close}
      </div>
    )
  return (
    <div
      className="page-toolbar normal-toolbar"
      style={{
        backgroundColor:
          color && color !== 'rgba(0, 0, 0, 0)'
            ? 'color-mix(in srgb, ' + color + ' 24%, var(--paper))'
            : undefined,
      }}
    >
      <div className="toolbar-left">
        {s.layout.sidebarHidden && !split && (
          <IconButton label="Show Sidebar" onClick={() => execute('sidebar')}>
            <PanelLeftOpen size={17} />
          </IconButton>
        )}
        <NavControls page={page} />
      </div>
      <BarAddress page={page} />
      <div className="toolbar-right">
        {pins}
        <TranslationButton page={page} activate={() => activate(page)} />
        {webURL(page.url) && (
          <IconButton label="Site Control Center" className="site-trigger" onClick={site}>
            <SiteIcon size={18} />
          </IconButton>
        )}
        {options}
        {close}
      </div>
    </div>
  )
}

export function LittleToolbar() {
  const { space, page } = current(useUI())
  const bar = useRef<HTMLDivElement>(null)
  const id = page?.id
  useEffect(() => {
    if (!bar.current || !id) return
    return watchHistorySwipe(
      bar.current,
      () => true,
      (distance, released) => swipeHistory(id, distance, released),
    )
  }, [id])
  return (
    <div className="little-toolbar" ref={bar}>
      <Lights />
      <NavControls page={page} />
      <Address page={page} wide />
      <div className="open-in">
        <button onClick={() => promote()} disabled={!page}>
          Open in {space.name}
          <ArrowUpRight size={14} />
        </button>
        <button aria-label="Choose Space" onClick={(e) => present({ kind: 'openIn' }, e.currentTarget)}>
          <ChevronDown size={13} />
        </button>
      </div>
    </div>
  )
}
