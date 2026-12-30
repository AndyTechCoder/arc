import {
  type DragEvent,
  type ReactNode,
  type CSSProperties,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from 'react'
import { Quote, ChevronDown, Columns2, Ellipsis, RefreshCw, X } from 'lucide-react'
import { springTiming } from '../../shared/spring'
import { webUIEntry } from '../../shared/webUI'
import { historyRows } from '../../shared/backForward'
import { toolbarStyle } from './toolbarColor'
import { ConnectionIcon, DeveloperInfo } from '../common/ConnectionIcon'
import type { Page } from '../../shared/types'
import { TranslationButton } from './Translation'
import { translationAvailable } from './translate'
import { shareQuote } from './quote'
import { permitsQuote } from '../../shared/quotes'
import { activeBoost } from '../../shared/boost'
import {
  cleanURL,
  displayURL,
  navigateTo,
  webURL,
  documentURL,
  secureWebOrigin,
} from '../../shared/urls'
import { activePage, backToReferrer, findPage, titleOf } from '../../shared/workspace'
import {
  current,
  darkAppearance,
  isMac,
  get,
  pageById,
  pendingSplit,
  dismiss,
  present,
  request,
  toast,
  update,
  useUI,
  usesToolbar,
  type DeveloperEdit,
} from '../store'
import { NARROW_WIDTH } from '../../shared/sidebar'
import { chooseReload, developer, ignoresCache, openControl } from './site'
import { keyFor } from '../../shared/commands'
import { SearchMark } from '../sidebar/SidebarSearch'
import { ToolbarPins } from './ExtensionPins'
import { SystemSymbol } from '../common/SystemSymbol'
import {
  BackIcon,
  ForwardIcon,
  IgnoreCacheIcon,
  PortionIcon,
  PortraitIcon,
  TerminalIcon,
  InspectIcon,
  LinkIcon,
  NetworkIcon,
  ExtensionsIcon,
  ReloadIcon,
  SidebarIcon,
  SiteIcon,
} from '../common/Icons'
import { IconButton, Lights, Keys, Popover } from '../common/Controls'
import { changeActivePage, guestAction, openBar, openURL, focusContent } from './navigation'
import { copyPages, dockSidebar, duplicateItems, execute } from './actions'
import { CopyButton } from './CopyButton'
import { PermissionGlyph } from './PermissionPopover'
import { siteEdit } from '../settings/Permissions'
import { setGrant } from '../../shared/permissions'

function activate(p?: Page) {
  if (!p) return
  update((s) => {
    const found = findPage(s.data, p.id)
    if (found) changeActivePage(s, found.tab, p.id)
  })
}

export function AddressAlerts({ page }: { page: Page }) {
  const quiet = useUI((s) => {
    if (!s.quietPermissions.length) return
    const guest = s.awake[page.id]?.guestId
    const origin = webURL(page.url)?.origin
    return s.quietPermissions.find((p) => p.guestId === guest && p.origin === origin)
  })
  const title =
    quiet?.permission === 'notifications' ? 'Review notification request' : 'Review location request'
  return (
    <>
      {quiet && (
        <IconButton
          className="quiet-request"
          aria-haspopup="dialog"
          label={title}
          data-tip={title + ' from ' + webURL(quiet.origin)?.host}
          onClick={() => {
            activate(page)
            update((s) => {
              const index = s.quietPermissions.findIndex((p) => p.id === quiet.id)
              if (
                index < 0 ||
                s.awake[page.id]?.guestId !== quiet.guestId ||
                webURL(page.url)?.origin !== quiet.origin
              )
                return
              const [request] = s.quietPermissions.splice(index, 1)
              s.permissions.unshift({ ...request, quiet: false })
            })
          }}
        >
          <PermissionGlyph name={quiet.permission} />
        </IconButton>
      )}
      <BlockedPopups page={page} />
    </>
  )
}

function BlockedPopups({ page }: { page: Page }) {
  const count = useUI((s) => s.awake[page.id]?.blockedPopups)
  if (!count) return null
  return (
    <IconButton
      className="blocked-popups"
      aria-haspopup="menu"
      label="Pop-ups Blocked"
      data-tip={'Pop-ups Blocked (' + (count > 25 ? '25+' : count) + ')'}
      onClick={async (event) => {
        const { left, bottom } = event.currentTarget.getBoundingClientRect()
        activate(page)
        const id = get().awake[page.id]?.guestId
        if (!id) return
        const result = await request('popupMenu', { id, point: { x: left, y: bottom + 3 } })
        if (!result) return
        siteEdit(result.profileId, result.origin, (prefs) =>
          setGrant((prefs.permissions ??= {}), 'popups', 'allow'),
        )
        toast('Pop-ups allowed. Try again on the page.')
      }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden
      >
        <rect x="1.65" y="3" width="14.7" height="12" rx="2.2" />
        <path d="M2 6.7h14" />
        <circle cx="13.5" cy="12.8" r="4.3" fill="#dc4145" stroke="none" />
        <path d="m12 11.3 3 3m0-3-3 3" stroke="white" strokeWidth="1.25" />
      </svg>
    </IconButton>
  )
}

function Direction({ page, forward = false }: { page?: Page; forward?: boolean }) {
  const status = useUI((s) => page && s.awake[page.id])
  const controlClick = useRef(false)
  const workspace = useUI((s) => s.data)
  const spaceId = useUI((s) => s.spaceId)
  const referrer = useUI((s) => current(s).tab?.referrerId) ?? page?.referrerPageId
  const parent = useMemo(
    () => (page && !forward && referrer ? backToReferrer(workspace, page.id, spaceId) : undefined),
    [workspace, spaceId, referrer, page?.id, forward],
  )
  const stack = useUI((s) => page && s.webUIHistory[page.id])
  const enabled = forward
    ? status?.forward || (stack && stack.index < stack.entries.length - 1)
    : status?.back || !!stack?.index || !!parent
  const op = forward ? 'forward' : 'back'
  const Icon = forward ? ForwardIcon : BackIcon
  const expanded = useUI(
    (s) => s.panel?.kind === 'navigationMenu' && s.panel.id === page?.id && s.panel.forward === forward,
  )
  async function history(target: HTMLElement, tab = false) {
    if (!page) return
    activate(page)
    const snapshot = await guestAction('history', page)
    if (
      !snapshot ||
      typeof snapshot !== 'object' ||
      !target.isConnected ||
      current().page?.id !== page.id ||
      current().page?.url !== page.url
    )
      return
    const source =
      parent && (parent.pages.find((p) => p.id === page.referrerPageId) ?? activePage(parent))
    const opener =
      parent && source ? { url: source.url, favicon: source.favicon, title: titleOf(parent) } : undefined
    const rows = historyRows(snapshot, forward, opener)
    if (!rows.length) return
    if (tab) {
      openURL(rows[0].url, {
        title: rows[0].title,
        destination: { zone: 'today', spaceId: get().spaceId },
      })
      return
    }
    if (!get().focused || get().panel) return
    present({ kind: 'navigationMenu', id: page.id, url: page.url, forward, rows }, target)
  }
  return (
    <IconButton
      label={forward ? 'Forward' : 'Back'}
      action={op}
      aria-haspopup="menu"
      aria-expanded={expanded}
      disabled={!enabled}
      onContextMenu={(e) => {
        e.preventDefault()
        if (isMac() && e.ctrlKey) {
          activate(page)
          if (!controlClick.current) void guestAction(op, page)
          controlClick.current = true
          return
        }
        void history(e.currentTarget)
      }}
      onPointerDown={() => {
        controlClick.current = false
      }}
      onAuxClick={(e) => {
        if (e.button === 1) void history(e.currentTarget, true)
      }}
      onClick={(e) => {
        activate(page)
        if (controlClick.current && e.detail) return
        if (e.metaKey || (!isMac() && e.ctrlKey)) void history(e.currentTarget, true)
        else void guestAction(op, page)
      }}
    >
      <Icon size={19} />
    </IconButton>
  )
}

const refreshMotion = {
  '--reload-turn': springTiming(0.395, 0.61, 0.65),
  '--reload-in': springTiming(0.18, 0.7, 0.15),
  '--reload-out': springTiming(0.19, 0.61, 0.22),
} as CSSProperties

// Stop works from the first navigation event. Only its drawing waits, so a
// fast response never flashes a cross. Time belongs to the page even if
// its toolbar moves or another window was showing the tab.
function ReloadGlyph({
  loading,
  start,
  dev,
  force,
}: {
  loading: boolean
  start?: number
  dev: boolean
  force: boolean
}) {
  const ordinary = loading && !dev && !force
  const [delayed, setDelayed] = useState(false)
  useLayoutEffect(() => {
    if (!ordinary) {
      setDelayed(false)
      return
    }
    const wait = 500 - (start === undefined ? 0 : performance.now() - start)
    setDelayed(wait <= 0)
    if (wait <= 0) return
    const id = setTimeout(() => setDelayed(true), wait)
    return () => clearTimeout(id)
  }, [ordinary, start])
  const stop = ordinary && delayed
  return (
    <span
      className="reload-glyph"
      style={refreshMotion}
      aria-hidden="true"
      data-icon={force ? 'double' : stop ? 'stop' : 'reload'}
      data-turn={(force && loading) || undefined}
    >
      <span className="reload-arrow">
        {force ? <IgnoreCacheIcon size={19} /> : <ReloadIcon size={19} />}
      </span>
      {!dev && !force && (
        <span className="reload-cross">
          <X size={20} strokeWidth={2} />
        </span>
      )}
    </span>
  )
}

function Refresh({ page }: { page?: Page }) {
  const status = useUI((s) => page && s.awake[page.id])
  const dev = useUI(
    (s) => s.options.mode !== 'little' && page && s.peek?.id !== page.id && developer(page, s),
  )
  const force = useUI((s) => page && ignoresCache(page, s))
  const bindings = useUI((s) => s.data.settings.shortcuts)
  const [shown, setShown] = useState(false)
  async function choose(e: MouseEvent<HTMLButtonElement>) {
    e.preventDefault()
    if (!page || shown || !webURL(page.url)) return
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
      point:
        e.detail || e.clientX || e.clientY
          ? { x: e.clientX, y: e.clientY }
          : { x: r.left + 4, y: r.top + 18 },
    }).finally(() => setShown(false))
    if (!result || current().page?.id !== page.id || current().page?.url !== page.url) return
    if (result === 'reload' || result === 'forceReload') chooseReload(page, result === 'forceReload')
    execute(result)
  }
  const main = (
    <IconButton
      label={status?.loading ? 'Stop Loading' : 'Reload'}
      disabled={!status && (!page || !webUIEntry(page.url))}
      className="refresh-button"
      data-ignore-cache={force || undefined}
      aria-haspopup={page && webURL(page.url) ? 'menu' : undefined}
      onContextMenu={(e) => void choose(e)}
      data-tip={status?.loading ? 'Stop Loading' : force ? 'Refresh (Ignore Cache)' : 'Reload'}
      action={status?.loading ? 'stop' : 'reload'}
      onClick={(e) => {
        activate(page)
        if (!status?.loading && page && (e.metaKey || (!isMac() && e.ctrlKey))) {
          const owner = findPage(get().data, page.id)
          if (owner) {
            const pane = owner.tab.pages.findIndex((p) => p.id === page.id)
            duplicateItems([owner.tab.id], e.shiftKey ? pane : undefined)
            return
          }
        }
        void guestAction(status?.loading ? 'stop' : e.shiftKey ? 'hardReload' : 'reload', page)
      }}
    >
      <ReloadGlyph
        key={page?.id}
        loading={!!status?.loading}
        start={status?.loadStart}
        dev={!!dev}
        force={!!force}
      />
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
  // The pointer starts on the ellipsis, above the menu. Highlight the
  // first available command until it moves, even if it misses the menu.
  const [initial, setInitial] = useState(true)
  useLayoutEffect(() => {
    const follow = () => setInitial(false)
    window.addEventListener('pointermove', follow, { once: true, capture: true })
    return () => window.removeEventListener('pointermove', follow, true)
  }, [])
  const s = useUI()
  const { page, status, profile } = current(s)
  const a = s.anchor
  const dev = page && developer(page, s)
  const point = a && { x: a.x + a.width / 2 - 100, y: a.y + a.height + 16 }
  const dark = s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark'
  async function clear() {
    dismiss()
    const origin = page && webURL(page.url)?.origin
    if (!origin) return
    await request('clear', { profileId: profile.id, origin, kinds: ['cookiesOnly'] })
    toast('Cookies cleared')
    void guestAction('reload', page)
  }
  return (
    <Popover
      className={'sidebar-options' + (dark ? ' menu-dark' : '') + (initial ? ' initial' : '')}
      width={200}
      height={dev ? 176 : 96}
      point={point}
    >
      <button disabled={!status && (!page || !webUIEntry(page.url))} onClick={() => execute('reload')}>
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

const headerMotion = { '--navigation-press': springTiming(0.3, 0.625, 0.5) } as CSSProperties

export function WindowHeader({ movingLights }: { movingLights?: boolean }) {
  const s = useUI()
  const { page } = current(s)
  return (
    <div
      style={headerMotion}
      className={'window-header' + (s.layout.sidebarWidth < NARROW_WIDTH ? ' narrow' : '')}
    >
      {!s.fullscreen && !s.mediaFullscreen && <Lights custom={s.edge || movingLights} />}
      {(s.layout.sidebarWidth >= NARROW_WIDTH || (usesToolbar(s) && !(page && developer(page, s)))) && (
        <IconButton
          action="sidebar"
          label={s.layout.sidebarHidden || s.mediaFullscreen ? 'Show Sidebar' : 'Hide Sidebar'}
          className="sidebar-button"
          onClick={dockSidebar}
        >
          <SidebarIcon size={19} />
        </IconButton>
      )}
      {(!usesToolbar(s) || (page && developer(page, s))) && (
        <NavControls page={page} narrow={s.layout.sidebarWidth < NARROW_WIDTH} />
      )}
    </div>
  )
}

export async function addressMenu(page?: Page, toolbar = false, compact = false) {
  activate(page)
  const s = get()
  const web = page && webURL(page.url)
  const ready = !!web && !!s.awake[page!.id]?.hasDocument
  const action = await request('menu', {
    items: [
      { label: 'Copy URL', id: 'copy', disabled: !page || !documentURL(page.url) },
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
      { label: 'Capture in Portrait Mode', id: 'portrait', disabled: !ready },
      {},
      { label: 'Manage Extensions…', id: 'extensions' },
      {},
      ...(!compact
        ? [
            {
              label: toolbar ? 'Hide Toolbar' : 'Show as Toolbar',
              id: 'toolbar',
              disabled:
                (current(s).tab?.pages.length ?? 0) > 1 || (s.fullscreen && s.layout.sidebarHidden),
            },
          ]
        : []),
      ...(toolbar && !compact
        ? [{ label: s.data.settings.fullURL ? 'Hide Full URL' : 'Show Full URL', id: 'fullURL' }]
        : []),
      {
        label: s.data.settings.sharedQuotes ? 'Disable Shared Quotes' : 'Enable Shared Quotes',
        id: 'quotes',
      },
    ],
  })
  if (!action) return
  if (action === 'fullURL' || action === 'quotes') {
    const key = action === 'quotes' ? 'sharedQuotes' : 'fullURL'
    update((d) => {
      // Match the verb shown when the menu opened, even if a different
      // window changed the preference while the menu was still tracking.
      d.data.settings[key] = !s.data.settings[key]
    })
    return
  }
  if (page && pageById(get(), page.id)?.url !== page.url) return
  if (action === 'toolbar' && usesToolbar(get()) !== toolbar) return
  if ((action === 'copy' || action === 'markdown') && page) void copyPages([page], action)
  else execute(action)
}

export function QuoteButton({ page }: { page: Page }) {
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

function PageSiteIcon({ page, size }: { page: Page; size: number }) {
  const boosted = useUI((s) => !!activeBoost(s.data, s.awake[page.id]?.profileId, page.url))
  return <SiteIcon size={size} boosted={boosted} />
}

// Advertise a web address to the OS the way a normal link would. The
// sidebar can consume the same payload as Finder or another application.
// Split toolbars already use their center as a drag handle for the pane.
function addressDrag(page?: Page) {
  const url = page && webURL(page.url)
  if (!url) return { draggable: false }
  return {
    draggable: true,
    onDragStart(event: DragEvent<HTMLButtonElement>) {
      const transfer = event.dataTransfer
      const href = cleanURL(url.href)
      transfer.effectAllowed = 'copyLink'
      transfer.setData('text/uri-list', href)
      transfer.setData('text/plain', href)
    },
  }
}

// A host that fits at rest keeps its first character when the URL buttons
// appear. If even the whole field is too short, keep the end of the host in
// view instead. A change in the buttons must never flip the clipped edge.
function useAddressFade(label: string, host: boolean) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const text = ref.current!
    const field = text.parentElement!.parentElement!
    function place() {
      const clipped = text.scrollWidth > text.clientWidth
      const end =
        clipped &&
        host &&
        text.scrollWidth > field.clientWidth - text.offsetLeft - text.parentElement!.offsetLeft
      text.scrollLeft = end ? text.scrollWidth : 0
      const fade = !clipped ? '' : end ? 'start' : 'end'
      if (text.dataset.fade !== fade) text.dataset.fade = fade
    }
    const observer = new ResizeObserver(place)
    observer.observe(text)
    observer.observe(field)
    place()
    return () => observer.disconnect()
  }, [label, host])
  return ref
}

export function Address({ page, pins, count = 0 }: { page?: Page; pins?: ReactNode; count?: number }) {
  const s = useUI()
  const status = page && s.awake[page.id]
  const internal = page?.url.startsWith('arc://')
  const label = !page
    ? s.layout.sidebarWidth < NARROW_WIDTH
      ? 'Search...'
      : 'Search or Enter URL...'
    : status?.loading && !status.hasDocument && page.title === displayURL(page.url)
      ? 'about:blank'
      : internal
        ? page.title
        : displayURL(page.url)
  const addressText = useAddressFade(label, !!page && /^https?:/.test(page.url))
  function edit() {
    activate(page)
    openBar(page ? 'location' : 'new', undefined, { compact: true })
  }
  const quoting = !!(page && status?.highlight && s.data.settings.sharedQuotes && permitsQuote(page.url))
  return (
    <div
      className={
        'address' +
        (quoting ? ' quoting' : '') +
        (!quoting && translationAvailable(s, page) ? ' translatable' : '') +
        (status?.loading ? ' loading' : '') +
        (!page ? ' empty' : '')
      }
      style={count ? ({ '--extension-space': count * 28 + 'px' } as React.CSSProperties) : undefined}
      onContextMenu={(e) => {
        e.preventDefault()
        void addressMenu(page)
      }}
    >
      {page?.url.startsWith('http:') && !secureWebOrigin(page.url) && (
        <i className="address-warning" role="img" aria-label="Insecure connection">
          <ConnectionIcon secure={false} />
        </i>
      )}
      <button
        className="address-body"
        {...addressDrag(page)}
        aria-label="Edit URL"
        data-tip={page?.title || page?.url}
        data-tip-cursor
        onClick={edit}
      >
        <SearchMark />
        <span dir="ltr" ref={addressText}>
          {label}
        </span>
      </button>
      {page && !quoting && <TranslationButton sidebar activate={() => activate(page)} page={page} />}
      {page && quoting && <QuoteButton page={page} />}
      {page && !internal && (
        <div className="url-actions">
          {pins}
          <CopyButton page={page} sidebar />
          <IconButton
            label="Site Control Center"
            className={'site-trigger ' + (s.panel?.kind === 'site' ? 'active' : '')}
            onClick={(e) => {
              activate(page)
              present({ kind: 'site' }, e.currentTarget)
            }}
          >
            <PageSiteIcon page={page} size={20} />
          </IconButton>
        </div>
      )}
      {page && !internal && <AddressAlerts page={page} />}
    </div>
  )
}

function DeveloperAddress({ page }: { page: Page }) {
  const active = useUI((s) => current(s).page?.id === page.id)
  const overlay = useUI((s) => active && s.panel?.kind === 'bar' && s.panel.placement === 'developer')
  const elsewhere = useUI((s) => s.awake[page.id]?.elsewhere)
  const draft = useUI((s) => (active ? s.developerDraft : undefined))
  const [marked, setMarked] = useState<string>()
  const field = useRef<HTMLInputElement>(null)
  const before = useRef<DeveloperEdit['before']>(undefined)
  const address = draft ?? page.url
  useLayoutEffect(() => {
    const input = field.current!
    function remember(event: InputEvent) {
      // Composition can replace a succession of provisional strings. Only
      // the selection before its first replacement is an undo boundary.
      if (event.isComposing && before.current) return
      before.current = {
        text: input.value,
        start: input.selectionStart ?? input.value.length,
        end: input.selectionEnd ?? input.value.length,
      }
    }
    input.addEventListener('beforeinput', remember)
    return () => input.removeEventListener('beforeinput', remember)
  }, [])
  useLayoutEffect(() => {
    if (!active) {
      field.current?.blur()
      setMarked(undefined)
      before.current = undefined
    }
  }, [active, page.url])

  function complete(input: HTMLInputElement, inputType: string) {
    if (get().panel?.kind === 'bar' || elsewhere || current().page?.id !== page.id) return
    const text = input.value
    const edit = {
      start: input.selectionStart ?? text.length,
      end: input.selectionEnd ?? text.length,
      inputType,
      before: before.current ?? { text: address, start: 0, end: address.length },
    }
    before.current = undefined
    setMarked(undefined)
    openBar('location', text, { developerEdit: edit })
  }
  return (
    <div className="dev-field" inert={overlay}>
      <input
        ref={field}
        role="combobox"
        aria-label="Developer URL"
        aria-expanded={false}
        aria-description={
          draft !== undefined ? 'Edited address. Current page is ' + page.url : undefined
        }
        aria-autocomplete="both"
        spellCheck="false"
        autoComplete="off"
        value={elsewhere ? displayURL(page.url) : (marked ?? address)}
        onFocus={() => {
          if (!active) activate(page)
        }}
        onBlur={(e) => {
          before.current = undefined
          setMarked(undefined)
          e.currentTarget.scrollLeft = 0
        }}
        onChange={(e) => {
          const event = e.nativeEvent as InputEvent
          if (event.isComposing) setMarked(e.currentTarget.value)
          else complete(e.currentTarget, event.inputType)
        }}
        onCompositionEnd={(e) => {
          if (e.currentTarget.value !== address) complete(e.currentTarget, 'insertCompositionText')
          else {
            before.current = undefined
            setMarked(undefined)
          }
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' || e.key === 'Enter') {
            e.preventDefault()
            e.stopPropagation()
            const next = e.key === 'Enter' && navigateTo(e.currentTarget.value, current().profile)
            if (e.key === 'Enter' && !next) return
            update((s) => {
              s.developerDraft = undefined
            })
            e.currentTarget.blur()
            if (next) openURL(next, { replace: true })
            focusContent()
          }
        }}
      />
    </div>
  )
}

function BarAddress({
  page,
  peek = false,
  split = false,
}: {
  page: Page
  peek?: boolean
  split?: boolean
}) {
  const full = useUI((s) => s.data.settings.fullURL && !s.awake[page.id]?.elsewhere)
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
      <div className="toolbar-link-tools">
        {quoting && <QuoteButton page={page} />}
        <CopyButton page={page} />
      </div>
      <button
        className="toolbar-url"
        {...addressDrag(split ? undefined : page)}
        aria-label="Edit URL"
        data-tip={page.title || page.url}
        data-tip-cursor
        onClick={() => {
          // A keyboard or accessibility press has no pointer-down on the pane.
          if (split) activate(page)
          openBar('location')
        }}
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
  const dark = useUI(darkAppearance)
  return (
    <div className="page-toolbar peek-toolbar" style={toolbarStyle(page.toolbarColor, dark)}>
      <div className="toolbar-left">
        <NavControls page={page} />
      </div>
      <BarAddress page={page} peek />
      <div className="toolbar-right">
        <AddressAlerts page={page} />
      </div>
    </div>
  )
}

export function EmptyToolbar() {
  const hidden = useUI((s) => s.layout.sidebarHidden)
  return (
    <div className="page-toolbar empty-toolbar">
      <div className="toolbar-left">
        {hidden && (
          <IconButton label="Show Sidebar" onClick={() => execute('sidebar')}>
            <SidebarIcon size={19} />
          </IconButton>
        )}
        <NavControls />
      </div>
      <button type="button" className="toolbar-url" onClick={() => openBar()}>
        <span className="truncate">Search or Enter URL…</span>
      </button>
      <div className="toolbar-right">
        <IconButton label="Site Control Center" className="site-trigger" disabled>
          <SiteIcon size={20} />
        </IconButton>
        <IconButton label="Split View Menu" className="bar-split" disabled>
          <Columns2 size={17} strokeWidth={2.1} />
        </IconButton>
      </div>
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
  const pins =
    !runtime?.elsewhere && profile.pinnedExtensions?.length ? (
      <ToolbarPins key={profile.id} profile={profile} tabId={runtime?.guestId} />
    ) : null
  const site = (e: MouseEvent) => present({ kind: 'site' }, e.currentTarget)
  const options = (
    <IconButton
      label="Split View Menu"
      className="bar-split"
      onClick={(e) => present({ kind: 'developer' }, e.currentTarget)}
    >
      {dev ? (
        <SystemSymbol name="developerSplit">
          <Columns2 size={16} strokeWidth={1.6} />
        </SystemSymbol>
      ) : (
        <Columns2 size={16} />
      )}
    </IconButton>
  )
  const close = split && (
    <IconButton
      label="Close Split View Pane"
      action="removePane"
      className="close-split"
      disabled={!!pendingSplit(s)}
      onClick={() => execute('removePane')}
    >
      <X size={16} />
    </IconButton>
  )
  const secure = page.url.startsWith('https:') && !runtime?.error
  const draft =
    s.developerDraft !== undefined && current(s).page?.id === page.id && s.developerDraft !== page.url
  const local = !secure && !runtime?.error && !!secureWebOrigin(page.url)
  if (dev)
    return (
      <div className="page-toolbar dev-toolbar" inert={runtime?.elsewhere}>
        <IconButton
          label="Site Settings"
          className="site-trigger"
          onClick={() => {
            activate(page)
            openControl()
          }}
        >
          {draft || local ? (
            <DeveloperInfo />
          ) : (
            <i className={secure ? 'developer-lock' : 'developer-warning'}>
              <ConnectionIcon secure={secure} />
            </i>
          )}
        </IconButton>
        <DeveloperAddress key={page.id} page={page} />
        <AddressAlerts page={page} />
        {runtime?.highlight && get().data.settings.sharedQuotes && permitsQuote(page.url) && (
          <QuoteButton page={page} />
        )}
        <IconButton label="Copy Link" action="copy" onClick={() => void copyPages([page])}>
          <LinkIcon size={20} strokeWidth={1.2} />
        </IconButton>
        <i className="dev-rule capture-tools" />
        <IconButton
          label="Capture Window"
          action="portrait"
          className="capture-tools"
          onClick={(e) => present({ kind: 'capture', mode: 'portrait' }, e.currentTarget)}
        >
          <PortraitIcon />
        </IconButton>
        <IconButton
          label="Capture"
          data-tip="Capture a portion of this page"
          action="capture"
          className="capture-tools"
          onClick={() => execute('capture')}
        >
          <SystemSymbol name="developerCamera">
            <PortionIcon size={17} />
          </SystemSymbol>
        </IconButton>
        <i className="dev-rule dev-tools" />
        <IconButton
          label="Toggle Console"
          className="dev-tools"
          action="console"
          onClick={() => execute('console')}
        >
          <SystemSymbol name="developerTerminal">
            <TerminalIcon />
          </SystemSymbol>
        </IconButton>
        <IconButton
          label="Toggle Network Panel"
          action="network"
          className="dev-tools"
          onClick={() => execute('network')}
        >
          <SystemSymbol name="developerNetwork">
            <NetworkIcon />
          </SystemSymbol>
        </IconButton>
        <IconButton
          label="Inspect Element"
          className="dev-tools"
          action="inspect"
          onClick={() => execute('inspect')}
        >
          <SystemSymbol name="developerInspect">
            <InspectIcon />
          </SystemSymbol>
        </IconButton>
        <i className="dev-rule dev-tools" />
        <TranslationButton page={page} activate={() => activate(page)} />
        {!runtime?.elsewhere && (
          <IconButton
            label="Extensions Menu"
            className="ext-menu"
            aria-haspopup="dialog"
            aria-expanded={s.panel?.kind === 'extensions' && current(s).page?.id === page.id}
            onClick={(e) => {
              activate(page)
              present({ kind: 'extensions' }, e.currentTarget)
            }}
          >
            <ExtensionsIcon />
          </IconButton>
        )}
        {pins}
        {options}
        {close}
      </div>
    )
  return (
    <div
      className="page-toolbar normal-toolbar"
      style={toolbarStyle(page.toolbarColor, darkAppearance(s))}
      inert={runtime?.elsewhere}
    >
      <div className="toolbar-left">
        {s.layout.sidebarHidden && !split && (
          <IconButton label="Show Sidebar" onClick={() => execute('sidebar')}>
            <SidebarIcon size={19} />
          </IconButton>
        )}
        <NavControls page={page} />
      </div>
      <BarAddress page={page} split={split} />
      <div className="toolbar-right">
        {pins}
        <TranslationButton page={page} activate={() => activate(page)} />
        <AddressAlerts page={page} />
        {documentURL(page.url) && (
          <IconButton label="Site Control Center" className="site-trigger" onClick={site}>
            <PageSiteIcon page={page} size={18} />
          </IconButton>
        )}
        {options}
        {close}
      </div>
    </div>
  )
}
