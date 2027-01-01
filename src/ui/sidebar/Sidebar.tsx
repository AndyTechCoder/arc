import { sidebarPitch, sidebarGap, type SidebarSlice } from '../../shared/sidebarRows'
import { useVisibleRows, nextSidebarStop } from './useVisibleRows'
import { clickFolder } from '../../shared/folderListing'
import { webURL } from '../../shared/urls'
import { localMedia } from '../../shared/localFile'
import { selectRow } from '../../shared/sidebarSelection'
import { keyFor, shortcutText } from '../../shared/commands'
import { savingPower } from '../../shared/battery'
import { unreadBadge } from '../../shared/favoriteBadge'
import { UnreadDot } from './UnreadDot'
import { MusicNotes } from './MusicNotes'
import { RecordingDot, recordingIn } from '../common/RecordingDot'
import { FavoriteIcon, FavoriteSelection } from './FavoriteIcon'
import { inactiveDescription, InactiveIcon, showInactive } from './InactiveIcon'
import { BuildBanner } from './BuildBanner'
import { InstantRow } from './InstantRow'
import { pasteAndGo, usePasteURLHint } from '../browser/pasteURL'
import { GroupHeading, TodayDivider } from './Today'
import { PinTitle } from './PinTitle'
import { pageLabel } from '../../shared/tabTitles'
import { pulse } from '../common/haptics'
import { SystemSymbol } from '../common/SystemSymbol'
import { NewSpaceEdge } from '../spaces/SpaceDisc'
import { openSpaceMenu } from '../spaces/menu'
import { textIcon } from '../../shared/symbols'
import { SymbolMark } from '../common/SymbolMark'
import {
  useEffect,
  useState,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type CSSProperties,
  type ReactNode,
  useLayoutEffect,
  createContext,
  useContext,
} from 'react'
import {
  TriangleAlert,
  ChevronDown,
  ClipboardPaste,
  Ellipsis,
  Search,
  Volume2,
  Star,
  X,
} from 'lucide-react'
import type { ID, Page, SidebarItem, Space, Tab } from '../../shared/types'
import {
  activePage,
  DEFAULT_WIDTH,
  hiddenSpaceHeader,
  locate,
  pinsCollapsed,
  renameSpace,
  tabById,
  titleOf,
} from '../../shared/workspace'
import { refreshPulls, usePullFailure } from '../spaces/GitHubFolder'
import { sidebarPull, showPullAuthor } from '../../shared/pulls'
import {
  current,
  get,
  organize,
  peekOn,
  pendingSplit,
  present,
  showToast,
  toast,
  update,
  useUI,
  request,
  notifyError,
  usesToolbar,
} from '../store'
import { LineEdit, Keys } from '../common/Controls'
import { SidebarSearch, ringId } from './SidebarSearch'
import { TabViewport } from './TabViewport'
import { SpaceMotion } from './SpaceMotion'
import { FolderContents } from './FolderContents'
import { Dock } from './Dock'
import { GithubMark, ArchiveIcon, Favicon, FolderIcon, PlusIcon } from '../common/Icons'
import { useSidebarPins } from '../browser/ExtensionPins'
import { Address, WindowHeader } from '../browser/Toolbar'
import {
  closeFolderPins,
  closePeek,
  closeTabs,
  editItem,
  focusContent,
  focusTab,
  joinTabs,
  openBar,
  resetTab,
  separatePinned,
  separate,
} from '../browser/navigation'
import { duplicateTab, execute } from '../browser/actions'
import { confirmDeleteFolder, itemMenu } from './context'
import { openedOnPress, press, stopSprings } from './press'
import { beginDrag, indicator } from './drag'
import { DragLift } from './DragLift'
import { Speaker } from './NowPlaying'
import { Shelf } from './Shelf'
import { useLiveCalendars } from './liveCalendar'
import { CalendarTime, JoinCard } from './AppPreview'
import type { PageJourney } from './paging'
import { themeValues } from '../../shared/themes'

const PreviewSpace = createContext<Space | null>(null)
function choosingNewTab(s: ReturnType<typeof get>) {
  return !!pendingSplit(s) || (s.panel?.kind === 'bar' && s.panel.mode === 'new')
}

function useListSelection() {
  const s = useUI()
  const preview = useContext(PreviewSpace)
  return current(preview ? { ...s, spaceId: preview.id } : s)
}

function select(event: MouseEvent, id: ID, pageId?: ID) {
  event.stopPropagation()
  const state = get()
  const { data } = state
  const { tab, space, profile } = current()
  const target = data.items[id]
  if (
    target?.kind === 'tab' &&
    event.altKey &&
    !event.shiftKey &&
    (state.platform === 'darwin' ? event.metaKey : event.ctrlKey) &&
    data.settings.optionLittle
  ) {
    const page = pageId ? target.pages.find((p) => p.id === pageId) : activePage(target)
    if (page && webURL(page.url)) {
      void request('sidebarLittle', page.id).catch(notifyError)
      return
    }
  }
  if (
    (event.metaKey || event.ctrlKey) &&
    !event.shiftKey &&
    !event.altKey &&
    profile.favorites.includes(id)
  ) {
    separatePinned(id, pageId)
    return
  }
  if (event.shiftKey || event.metaKey || event.ctrlKey) {
    const next = selectRow(data, space, state.layout, tab?.id, state, id, event.shiftKey)
    update((s) => {
      s.multi = next.multi
      s.multiAnchor = next.multiAnchor
    })
    return
  }
  if (target.kind === 'folder') {
    update((s) => {
      const folder = s.data.items[id]
      if (folder?.kind === 'folder') clickFolder(s.data, folder, s.layout, tab?.id)
    })
    return
  }
  if (event.altKey) {
    if (target.pages.length > 1) separate(id)
    else if (tab?.id === id) duplicateTab(id, true)
    else if (tab) {
      joinTabs(tab.id, id, 'horizontal')
    }
    return
  }
  if (openedOnPress(event) && tab?.id === id && (!pageId || tab.activePage === pageId) && !get().panel) {
    focusContent()
    return
  }
  focusTab(id, pageId)
}

// AppKit can continue a click count after a row moved under the pointer
// or a different window became key. Accept Chromium's timing, but require
// both clicks on this row (and on this pane in a split).
function useRowDoubleClick() {
  const first = useRef<{ target: WeakRef<Element>; focus: number } | null>(null)
  function target(e: MouseEvent) {
    return (e.target as Element).closest(
      '.pane-chip,[data-part],[data-item],.row-close,.row-action,.tab-speaker,.return-pin,input',
    )
  }
  return {
    onClickCapture(e: MouseEvent) {
      if (e.detail === 2) return
      const hit = e.detail === 1 && target(e)
      first.current = hit ? { target: new WeakRef(hit), focus: get().focusRevision } : null
    },
    onDoubleClickCapture(e: MouseEvent) {
      const start = first.current
      first.current = null
      if (!(e.target as Element).closest('[data-item]')) return
      if (!start || start.focus !== get().focusRevision || start.target.deref() !== target(e))
        e.stopPropagation()
    },
  }
}

function itemEvents(id: ID) {
  return {
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      void itemMenu(id, e.currentTarget, e.altKey).catch(notifyError)
    },
    onPointerDown: (e: PointerEvent<HTMLElement>) => beginDrag(e, id),
    onMouseDown: (e: MouseEvent<HTMLElement>) => press(e, id),
    onAuxClick: (e: MouseEvent) => {
      if (e.button === 1 && get().data.items[id]?.kind === 'tab') closeTabs([id])
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        ;(e.currentTarget as HTMLElement).click()
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault()
        const { multi } = get()
        if (multi.length > 1 && multi.includes(id)) void closeTabs(multi, true)
        else if (get().data.items[id]?.kind === 'folder') confirmDeleteFolder(id)
        else void closeTabs([id], multi.includes(id))
      }
      if (e.key === 'F2') editItem(id)
    },
  }
}

// Arc lays a continuous yellow stroke underneath equally long black dashes.
// Normalize the SVG path so that resizing a row cannot leave a partial dash
// where the ends meet. The highlight follows Developer Mode, independently
// of whether the active document is in a Peek.
function DeveloperHighlight() {
  const path = useRef<SVGRectElement>(null)
  useLayoutEffect(() => {
    const outline = path.current!
    const svg = outline.ownerSVGElement!
    function measure(width: number) {
      outline.setAttribute('pathLength', String(width < 210 ? 60 : width < 346 ? 80 : 100))
    }
    // The initial resize arrives after layout and before the first paint.
    // Reading clientWidth here forces a layout in the middle of switching
    // tabs, before the viewport has moved the newly selected row.
    const observer = new ResizeObserver(([entry]) => measure(entry.contentRect.width))
    observer.observe(svg)
    return () => observer.disconnect()
  }, [])
  return (
    <svg aria-hidden className="developer-outline">
      <rect x={1} y={1} rx={11} />
      <rect
        x={1}
        y={1}
        rx={11}
        ref={path}
        stroke="#000"
        strokeOpacity={0.8}
        strokeDasharray="1 1"
        strokeDashoffset={1}
      />
    </svg>
  )
}

function PeekBadge({ id }: { id: ID }) {
  const peek = useUI((s) => peekOn(s, id))
  // Keep only the image while it springs away. In particular a tab
  // promoted to Today can already be navigating during this transition.
  const [prior, retain] = useState<Pick<Page, 'url' | 'title' | 'favicon'>>()
  const badge = peek || prior
  const element = useRef<HTMLSpanElement>(null)
  const url = peek?.url,
    title = peek?.title,
    favicon = peek?.favicon
  useLayoutEffect(() => {
    if (url !== undefined && title !== undefined) {
      retain({ url, title, favicon })
      return
    }
    const el = element.current
    if (!el) return
    let disposed = false
    const finish = () => {
      if (!disposed) retain(undefined)
    }
    const animation = el.getAnimations()[0]
    if (animation) void animation.finished.then(finish, finish)
    else finish()
    return () => {
      disposed = true
    }
  }, [url, title, favicon])
  if (!badge) return null
  return (
    <span
      ref={element}
      aria-hidden={!peek}
      className={'peek-badge' + (peek ? '' : ' leaving')}
      title={'Peek: ' + badge.title}
    >
      <Favicon placeholder {...badge} size={16} />
    </span>
  )
}

async function returnFavorite(id: ID, part?: ID) {
  const before = get()
  const { tab, profile } = current(before)
  if (tab?.id !== id || !profile.favorites.includes(id)) return
  const page = part ? tab.pages.find((p) => p.id === part) : activePage(tab)
  // Repeated clicks at home should leave both the live document and
  // any open Peek alone. A split tile addresses just the clicked pane.
  if (!page?.home || page.home.url === page.url) return
  if (before.peek) {
    if (before.peekOwner !== id) return
    await closePeek('backdrop')
    const after = get()
    const active = current(after)
    const target = active.tab?.pages.find((p) => p.id === page.id)
    // The Peek may have vetoed closing, or the user may have moved
    // elsewhere while reviewing an unsaved-changes prompt.
    if (
      after.peek ||
      after.spaceId !== before.spaceId ||
      active.tab?.id !== id ||
      !active.profile.favorites.includes(id) ||
      target?.url !== page.url ||
      target.home?.url !== page.home.url
    )
      return
  }
  resetTab(id, page.id)
}

function Favorite({ item }: { item: Tab }) {
  const s = useUI()
  const { tab, space, profile, primary } = useListSelection()
  const page = tab?.id === item.id && primary ? primary : activePage(item)
  const unread = unreadBadge(item, profile)
  const inactive = tab?.id !== item.id && showInactive(s, page.id)
  const selected =
    tab?.id === item.id &&
    !(
      space.id === s.spaceId &&
      (choosingNewTab(s) || (s.instant?.spaceId === space.id && s.instant.active))
    )
  const status = s.awake[page.id]
  const title = titleOf(item)
  const home = page.home ?? page
  const music = item.pages.some((part) => {
    const sound = s.awake[part.id]
    return sound?.audible && sound.media?.playing !== false && musicSite(hostOf(part.url))
  })
  const showNotes = music && s.data.settings.animations && !savingPower(s)
  const recording = recordingIn(s, item)
  const split = item.pages.length > 1
  return (
    <div
      id={ringId(space.id, item.id)}
      data-item={item.id}
      data-sharing={
        item.pages.some((p) => s.sharing.some((share) => share.sharedPage === p.id)) || undefined
      }
      className={
        'favorite ' +
        (selected ? 'current ' : '') +
        (split ? 'split ' : '') +
        (s.drag?.ids.includes(item.id) ? 'drag-source' : '')
      }
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      aria-label={title}
      aria-description={inactiveDescription(inactive, unread ? 'Unread messages' : undefined)}
      data-tip={split ? undefined : title}
      data-tip-cursor
      onClick={(e) => select(e, item.id)}
      onDoubleClick={(e) => {
        e.stopPropagation()
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
        const pane = (e.target as Element).closest<HTMLElement>('[data-part]')
        void returnFavorite(item.id, pane?.dataset.part).catch(notifyError)
      }}
      {...itemEvents(item.id)}
    >
      <FavoriteSelection home={split ? undefined : home} icon={item.icon} />
      {split && !item.icon ? (
        <div className={'favorite-panes ' + item.axis}>
          {item.pages.map((part) => {
            const unloaded = tab?.id !== item.id && showInactive(s, part.id)
            const size = item.pages.length > 2 ? 12 : 16
            return (
              <button
                key={part.id}
                data-part={part.id}
                aria-pressed={selected && part.id === page.id}
                data-sharing={s.sharing.some((share) => share.sharedPage === part.id) || undefined}
                aria-label={pageLabel(part)}
                aria-description={inactiveDescription(unloaded)}
                data-tip={pageLabel(part)}
                data-tip-cursor
                onClick={(event) => select(event, item.id, part.id)}
              >
                {recording(part) && <RecordingDot />}
                <InactiveIcon inactive={unloaded} size={size}>
                  <Favicon placeholder {...(part.home ?? part)} icon={part.pane?.icon} size={size} />
                </InactiveIcon>
              </button>
            )
          })}
        </div>
      ) : (
        <FavoriteIcon home={home} icon={item.icon} inactive={inactive} />
      )}
      <UnreadDot app={unread} animate={s.data.settings.animations && !savingPower(s)} />
      {!split && <CalendarTime item={item} />}
      {showNotes && <MusicNotes />}
      {(!split || item.icon) && item.pages.some(recording) && <RecordingDot />}
      {selected && page && developer(s.peekOwner === item.id && s.peek ? s.peek : page, s) && (
        <DeveloperHighlight />
      )}
      <PeekBadge id={item.id} />
      {status?.loading && <span className="mini-progress" />}
      {!showNotes && item.pages.some((part) => s.awake[part.id]?.audible) && (
        <Volume2 className="fav-sound" size={11} />
      )}
    </div>
  )
}

function Favorites() {
  const s = useUI()
  const { profile } = useListSelection()
  const ids = profile.favorites
  const [viewport, measure] = useState(() => ({ width: innerWidth, scale: devicePixelRatio }))
  useEffect(() => {
    // Moving to a Retina display can change the scale without a resize.
    const standard = matchMedia('(resolution: 1dppx)')
    const resized = () => measure({ width: innerWidth, scale: devicePixelRatio })
    window.addEventListener('resize', resized)
    standard.addEventListener('change', resized)
    return () => {
      window.removeEventListener('resize', resized)
      standard.removeEventListener('change', resized)
    }
  }, [])
  const width = Math.min(s.layout.sidebarWidth, viewport.width / 2)
  const drag = s.drag
  const slot = drag?.slot
  const order = slot !== undefined && drag ? favoriteDrop(ids, drag.ids[0] ?? '', slot).order : ids
  const grid = favoriteGrid(width, order.length)
  const offer = ids.length === 0 && (!profile.dismissedFavorites || slot !== undefined)
  const moving = order.length > 0 && !!drag
  return (
    <div
      className={
        'favorites' + (offer ? ' empty' : !ids.length ? ' none' : '') + (moving ? ' reordering' : '')
      }
      data-testid="favorites"
      style={{ height: offer ? 93.5 : grid.height }}
    >
      {offer ? (
        <div className={'empty-favorites' + (slot !== undefined ? ' receiving' : '')}>
          <svg className="dashes" aria-hidden>
            <path d={emptyFavoritesEdge(width - 16)} />
          </svg>
          <span className="empty-star">
            <SystemSymbol name="emptyFavoriteStar">
              <Star strokeWidth={0} size={12} fill="currentColor" />
            </SystemSymbol>
          </span>
          <strong>Drag to add Favorites</strong>
          <span className="favorite-hint">Favorites keep your most used sites and apps close</span>
          {!drag && (
            <button
              aria-label="Dismiss Favorites"
              onClick={() =>
                update((d) => {
                  current(d).profile.dismissedFavorites = true
                })
              }
            >
              <SystemSymbol name="emptyFavoriteDismiss">
                <X size={12} strokeWidth={2.35} />
              </SystemSymbol>
            </button>
          )}
        </div>
      ) : (
        ids.map((id) => {
          const item = tabById(s.data, id)
          const frame = grid.frame(order.indexOf(id), viewport.scale)
          return (
            item && (
              <div
                className="favorite-slot"
                key={id}
                style={{ ...frame, '--tile-offset': (frame.left % 1) + 'px' } as CSSProperties}
              >
                <Favorite item={item} />
              </div>
            )
          )
        })
      )}
    </div>
  )
}

function SpaceHeader({ space, showingPin }: { space: Space; showingPin: boolean }) {
  const s = useUI()
  const collapsed = pinsCollapsed(s.data, space, s.layout)
  const editing = s.editing?.space && s.editing.id === space.id
  const choosing = s.panel?.kind === 'icon' && s.panel.space && s.panel.id === space.id
  const hasPins = space.pinned.length > 0
  function menu(e: MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (!editing) void openSpaceMenu(space.id, 'header', e.currentTarget, { x: e.clientX, y: e.clientY })
  }
  function toggle(e: MouseEvent) {
    if (editing || e.detail > 1) return
    if (!hasPins) return editItem(space.id, true)
    execute(collapsed ? 'expandPins' : 'collapsePins')
  }
  function save(name: string) {
    organize('Rename Space', (d) => {
      renameSpace(d.data, space.id, name)
    })
  }
  return (
    <div
      className={[
        'space-heading',
        collapsed && hasPins && 'collapsed',
        showingPin && 'showing-pin',
        s.drag?.collapsedHeader === space.id && 'pin-drop',
        !hasPins && 'unpinned',
        !space.icon && 'no-icon',
        choosing && 'choosing-icon',
        editing && 'renaming',
      ]
        .filter(Boolean)
        .join(' ')}
      onContextMenu={menu}
      onClick={(e) => {
        if (e.target === e.currentTarget) toggle(e)
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <button
        className="collapse-space"
        aria-label={
          !hasPins ? 'Rename Space' : collapsed ? 'Expand Pinned Tabs' : 'Collapse Pinned Tabs'
        }
        disabled={editing}
        tabIndex={hasPins ? 0 : -1}
        onClick={toggle}
      >
        <span className="space-icon">
          {space.icon ? (
            <SymbolMark icon={space.icon} />
          ) : choosing ? (
            <span className="icon-slot" />
          ) : null}
        </span>
        {hasPins && (
          <SystemSymbol name="spaceDisclosure">
            <ChevronDown size={18} strokeWidth={2.75} />
          </SystemSymbol>
        )}
      </button>
      {editing ? (
        <LineEdit
          label="Space name"
          value={space.automaticName ? '' : space.name}
          allowEmpty
          save={save}
        />
      ) : (
        <button className="space-name truncate" onClick={toggle}>
          {space.name}
        </button>
      )}
      {editing ? (
        <button
          className="space-done"
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => e.currentTarget.parentElement?.querySelector('input')?.blur()}
        >
          Done
        </button>
      ) : (
        <button aria-label="Edit Space" className="space-edit" onClick={menu}>
          <SystemSymbol name="spaceMore">
            <Ellipsis size={17} strokeWidth={2.8} />
          </SystemSymbol>
        </button>
      )}
    </div>
  )
}

import { developer } from '../browser/site'
import {
  favoriteGrid,
  favoriteDrop,
  emptyFavoritesEdge,
  musicSite,
  MIN_WIDTH,
  MAX_WIDTH,
  sidebarDrag,
} from '../../shared/sidebar'
import { displayURL, hostOf } from '../../shared/urls'

function PinIcon({
  id,
  page,
  icon,
  inactive,
}: {
  id: ID
  page: Page
  icon?: string
  inactive: boolean
}) {
  const [hover, setHover] = useState(false)
  const [separate, setSeparate] = useState(false)
  useEffect(() => {
    if (!hover) return
    const modifier = (e: globalThis.KeyboardEvent) => setSeparate(e.metaKey || e.ctrlKey)
    const leave = () => setHover(false)
    const start = window.arc.on('shortcutPress', (key) => {
      if (key === 'Meta' || key === 'Control') setSeparate(true)
    })
    const stop = window.arc.on('shortcutRelease', (key) => {
      if (key === 'Meta' || key === 'Control') setSeparate(false)
    })
    window.addEventListener('keydown', modifier, true)
    window.addEventListener('keyup', modifier, true)
    window.addEventListener('blur', leave)
    return () => {
      start()
      stop()
      window.removeEventListener('keydown', modifier, true)
      window.removeEventListener('keyup', modifier, true)
      window.removeEventListener('blur', leave)
    }
  }, [hover])
  function reset(e: MouseEvent) {
    e.stopPropagation()
    if (e.metaKey || e.ctrlKey) separatePinned(id)
    else {
      resetTab(id, page.id)
      focusTab(id)
    }
  }
  const back = 'Back to Pinned URL'
  const label = separate ? 'Separate From Pinned Tab' : back
  return (
    <>
      <button
        className="row-icon return-pin"
        aria-label={hover ? label : back}
        data-preview={hover || undefined}
        onMouseEnter={(e) => {
          setSeparate(e.metaKey || e.ctrlKey)
          setHover(true)
        }}
        onMouseLeave={() => setHover(false)}
        onClick={reset}
      >
        {hover && !separate ? (
          <Favicon placeholder {...(page.home ?? page)} icon={icon} />
        ) : (
          <InactiveIcon inactive={inactive}>
            <Favicon placeholder {...page} />
          </InactiveIcon>
        )}
        <svg className="pin-slash" width="4" height="15" viewBox="0 0 4 15" aria-hidden>
          <path d="M1 14 3 1" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      <span className="pin-subtitle truncate" aria-hidden>
        {label}
      </span>
    </>
  )
}

function closeFromRow(e: MouseEvent, id: ID, keep: boolean, today: boolean) {
  e.stopPropagation()
  const el = e.currentTarget.closest('.side-row')
  if (
    el &&
    keep &&
    get().data.settings.animations &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    // Sample the critical spring on the row, independent of React updates.
    el.animate(
      Array.from({ length: 30 }, (_, i) => {
        const x = (14 * i) / 120
        return { transform: 'scale(' + (i === 29 ? 1 : 1 - 0.1 * (1 + x) * Math.exp(-x)) + ')' }
      }),
      { duration: 242, easing: 'linear' },
    )
  }
  closeTabs([id], !today && !keep)
}

function TabSound({ tab, page, chip = false }: { tab: Tab; page: Page; chip?: boolean }) {
  const muted = !!page.muted
  const label = muted ? 'Unmute Tab' : 'Mute Tab'
  const toggle = (event: MouseEvent) => {
    event.stopPropagation()
    update((s) => {
      const current = tabById(s.data, tab.id)?.pages.find((p) => p.id === page.id)
      if (!current) return
      if (muted) delete current.muted
      else current.muted = true
    })
  }
  const glyph = (
    <SystemSymbol name={muted ? 'playerTabMuted' : 'playerTabSound'}>
      <Speaker muted={muted} sidebar />
    </SystemSymbol>
  )
  const props = {
    className: 'tab-speaker',
    'aria-label': label,
    'aria-description': tab.pages.length > 1 ? pageLabel(page) : undefined,
    'data-tip': label,
    onClick: toggle,
  }
  if (!chip) return <button {...props}>{glyph}</button>
  return (
    <span
      {...props}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.stopPropagation()
        e.preventDefault()
        e.currentTarget.click()
      }}
    >
      {glyph}
    </span>
  )
}

function FolderAction({ id, live, children }: { id: ID; live: boolean; children: ReactNode }) {
  return live ? <LiveFolderAction id={id}>{children}</LiveFolderAction> : children
}

function LiveFolderAction({ id, children }: { id: ID; children: ReactNode }) {
  const failed = usePullFailure(id)
  if (!failed) return children
  return (
    <button
      aria-label="Retry GitHub update"
      data-tip="Failed to update. Click to refresh."
      className="row-action visible live-warning"
      onClick={(e) => {
        e.stopPropagation()
        void refreshPulls(id, true)
      }}
    >
      <TriangleAlert size={16} strokeWidth={2} />
    </button>
  )
}

function Row({
  item,
  depth = 0,
  today = false,
  childCount,
  children,
}: {
  childCount: number
  children?: ReactNode
  item: SidebarItem
  depth?: number
  today?: boolean
}) {
  const s = useUI()
  const { tab, space, primary } = useListSelection()
  const folder = item.kind === 'folder'
  const open = folder && (s.layout.folders[item.id] ?? item.open)
  const page = !folder && (tab?.id === item.id && primary ? primary : activePage(item))
  const split = !folder && item.pages.length > 1
  const selected =
    tab?.id === item.id &&
    !(
      space.id === s.spaceId &&
      (choosingNewTab(s) || (s.instant?.spaceId === space.id && s.instant.active))
    )
  const inactive = !!page && tab?.id !== item.id && showInactive(s, page.id)
  const away = !split && page && page.home && page.url !== page.home.url
  const live = !folder && sidebarPull(s.data, item, space.profileId)
  const byline = live && !away && showPullAuthor(s.data, live)
  const keep = !!(!today && (selected || away))
  const unread = !folder && !selected && item.unread === true
  const paneClose = split && selected && today && !item.name && !item.icon
  const editing = s.editing?.id === item.id
  const renamePin = !folder && !today && !away && !split && !editing && s.pinRenames?.[item.id]
  const status = page ? s.awake[page.id] : undefined
  const untitled =
    page &&
    today &&
    !split &&
    !item.name &&
    status?.loading &&
    !status.hasDocument &&
    page.title === displayURL(page.url)
  const title =
    page && !item.name && !split && status?.error && status.error.code !== 0
      ? hostOf(status.error.url) || titleOf(item)
      : untitled
        ? 'Untitled'
        : titleOf(item)
  const recording = recordingIn(s, item)
  const activeShare = s.sharing.length === 1 ? s.sharing[0] : undefined
  const offer =
    page &&
    status?.guestId &&
    !status.elsewhere &&
    activeShare?.canSwitch &&
    (webURL(page.url) || localMedia(page.url)) &&
    activeShare.requestingPage &&
    s.awake[activeShare.requestingPage]?.profileId === status.profileId &&
    (!activeShare.excludeSelf || activeShare.requestingPage !== page.id) &&
    activeShare.sharedPage !== page.id
      ? activeShare
      : undefined
  // A named or customized split has one shared row. Prefer the
  // pane making sound even when it isn't the focused pane.
  const sound =
    page &&
    (split && (item.name || item.icon)
      ? (item.pages.find((p) => !p.muted && s.awake[p.id]?.audible) ?? item.pages.find((p) => p.muted))
      : (page.muted || status?.audible) && page)
  const icon = item.icon
  const dev = page && !byline && developer(page, s)
  const classes = [
    'side-row',
    selected ? 'current' : '',
    folder ? 'folder' : 'tab',
    s.multi.includes(item.id) ? 'multi' : '',
    split && !item.name && !item.icon ? 'split-tab' : '',
    editing ? 'editing' : '',
    indicator(item.id, s.drag),
    byline ? 'pull-row' : '',
    live ? 'pull-item' : '',
    away ? 'away' : '',
    dev ? 'developer' : '',
  ].join(' ')
  const offset = Math.min(depth * 16, 80)
  function rename(name: string) {
    organize(folder ? 'Rename Folder' : 'Rename Tab', (d) => {
      const target = d.data.items[item.id]
      if (target) target.name = name
    })
  }
  return (
    <>
      <div
        className={classes}
        data-sharing={
          (!folder && item.pages.some((p) => s.sharing.some((share) => share.sharedPage === p.id))) ||
          undefined
        }
        id={ringId(space.id, item.id)}
        data-item={item.id}
        data-active-tab={tab?.id === item.id || undefined}
        data-row-page={page ? page.id : undefined}
        data-testid={folder ? 'folder' : 'tab'}
        style={{ marginLeft: offset, '--row-indent': offset + 'px' } as CSSProperties}
        role="button"
        tabIndex={0}
        aria-label={title}
        aria-description={inactiveDescription(inactive, unread ? 'Unread tab' : undefined)}
        aria-pressed={s.multi.includes(item.id) || (folder ? undefined : selected)}
        aria-expanded={folder ? open : undefined}
        {...itemEvents(item.id)}
        onDoubleClick={(e) => {
          e.stopPropagation()
          if (e.metaKey || e.ctrlKey || e.shiftKey) return
          if ((e.target as Element).closest('.row-close,.row-action,.tab-speaker,.return-pin,input'))
            return
          editItem(item.id)
        }}
        onClick={(e) => {
          if (!editing) select(e, item.id)
        }}
      >
        {split && !item.name && !item.icon && !editing ? (
          <span className="pane-chips">
            {item.pages.map((p) => {
              const unloaded = tab?.id !== item.id && showInactive(s, p.id)
              return (
                <button
                  key={p.id}
                  aria-description={inactiveDescription(unloaded)}
                  data-page={p.id}
                  aria-label={pageLabel(p)}
                  aria-pressed={selected && p.id === primary?.id}
                  className={'pane-chip' + (page && p.id === page.id ? ' active' : '')}
                  data-sharing={s.sharing.some((share) => share.sharedPage === p.id) || undefined}
                  onClick={(e) => select(e, item.id, p.id)}
                  data-tip={pageLabel(p)}
                  data-tip-cursor
                >
                  {recording(p) && <RecordingDot />}
                  {p.muted || s.awake[p.id]?.audible ? (
                    <TabSound chip tab={item} page={p} />
                  ) : (
                    <InactiveIcon inactive={unloaded}>
                      <Favicon placeholder {...p} icon={p.pane?.icon} />
                    </InactiveIcon>
                  )}
                  <span className="truncate">{pageLabel(p)}</span>
                  {paneClose && (
                    <span
                      className="pane-archive row-close"
                      role="button"
                      tabIndex={-1}
                      aria-label={'Archive ' + pageLabel(p)}
                      data-tip="Archive this item"
                      data-tip-option="Separate from Split View"
                      aria-description={
                        (s.platform === 'darwin' ? 'Option' : 'Alt') +
                        '-click to separate from Split View'
                      }
                      onClick={(e) => {
                        e.stopPropagation()
                        separate(item.id, p.id, !e.altKey)
                      }}
                    >
                      <ArchiveIcon />
                    </span>
                  )}
                </button>
              )
            })}
          </span>
        ) : (
          <>
            {!folder && item.pages.some(recording) && <RecordingDot />}
            {away && page && !editing ? (
              <PinIcon id={item.id} page={page} icon={icon} inactive={inactive} />
            ) : (
              <span className="row-icon">
                {folder ? (
                  icon && !icon.startsWith('symbol:') ? (
                    <span className="item-emoji">{icon}</span>
                  ) : (
                    <FolderIcon
                      size={18}
                      icon={icon}
                      github={!!item.github || !!item.pendingGitHub}
                      open={open}
                      peeked={!open && childCount > 0}
                      preview={
                        (s.panel?.kind === 'folder' && s.panel.id === item.id) ||
                        s.drag?.target?.folderId === item.id
                      }
                    />
                  )
                ) : (
                  <InactiveIcon inactive={inactive}>
                    {live && !icon ? (
                      <GithubMark />
                    ) : (
                      <Favicon
                        placeholder
                        {...((page && (page.home ?? page)) || activePage(item))}
                        icon={icon}
                      />
                    )}
                  </InactiveIcon>
                )}
                {status?.loading && <span className="loader" />}
              </span>
            )}
            {!editing && !folder && sound && <TabSound tab={item} page={sound} />}
            {editing ? (
              <LineEdit label={folder ? 'Folder name' : 'Tab name'} value={title} save={rename} />
            ) : renamePin &&
              renamePin.name === title &&
              s.data.settings.animations &&
              !matchMedia('(prefers-reduced-motion: reduce)').matches ? (
              <PinTitle key={renamePin.token} {...renamePin} />
            ) : (
              <span
                data-tip={(folder || live) && s.data.settings.folderPreview ? undefined : title}
                data-tip-tab={folder ? undefined : item.name || live || split ? 'title' : 'rename'}
                data-tip-cursor
                dir="auto"
                className="row-title truncate"
              >
                {away && page ? pageLabel(page) : title}
                {byline && <small className="truncate">{live.author}</small>}
                {dev && page && <small className="truncate">{displayURL(page.url)}</small>}
              </span>
            )}
          </>
        )}
        {!editing && (
          <>
            {folder ? (
              !open && childCount > 0 ? (
                <button
                  className="row-close"
                  aria-label="Close This Folder"
                  data-tip="Close This Folder"
                  onClick={(e) => {
                    e.stopPropagation()
                    void closeFolderPins(item.id)
                  }}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 14 14"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    aria-hidden
                  >
                    <path d="M2 7h10" />
                  </svg>
                </button>
              ) : (
                <FolderAction id={item.id} live={!!item.github}>
                  <button
                    aria-label="Preview Folder"
                    className="row-action"
                    onClick={(e) => {
                      e.stopPropagation()
                      present({ kind: 'folder', id: item.id }, e.currentTarget.closest('.side-row'))
                    }}
                  >
                    <Search size={14} />
                  </button>
                </FolderAction>
              )
            ) : (
              <>
                {selected && page && developer(s.peekOwner === item.id && s.peek ? s.peek : page, s) && (
                  <DeveloperHighlight />
                )}
                {unread && <span className="tab-unread" aria-hidden />}
                <PeekBadge id={item.id} />
                {offer && page && status?.guestId && (
                  <button
                    className="row-action present-tab"
                    aria-label="Share this tab instead"
                    data-tip="Share this tab instead"
                    onClick={(e) => {
                      e.stopPropagation()
                      const guestId = status.guestId!
                      focusTab(item.id, page.id)
                      void request('switchDisplay', {
                        id: offer.id,
                        guestId,
                        pageId: page.id,
                        url: page.url,
                      })
                        .then((ok) => {
                          if (!ok) toast('The tab changed. Choose a tab to share again.')
                        })
                        .catch(notifyError)
                    }}
                  >
                    <SystemSymbol name="shareTab">
                      <svg
                        width="18"
                        height="13"
                        viewBox="0 0 18 16"
                        preserveAspectRatio="none"
                        fill="currentColor"
                        aria-hidden
                      >
                        <path
                          d="M4.7 8V3.6a2 2 0 0 1 2-2h8.2a2 2 0 0 1 2 2v7.3a2 2 0 0 1-2 2H10"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.35"
                        />
                        <rect x="7" y="3.9" width="7.6" height="6.7" rx=".8" />
                        <circle cx="4.1" cy="8.5" r="2.2" stroke="none" />
                        <path d="M.2 14.2c0-1.7 1.7-2.8 3.9-2.8s3.9 1 3.9 2.8c0 .6-.5.9-1.2.9H1.4c-.7 0-1.2-.3-1.2-.9Z" />
                      </svg>
                    </SystemSymbol>
                  </button>
                )}
                {!paneClose && (
                  <button
                    className="row-close"
                    aria-label={(keep ? 'Close ' : 'Archive ') + title}
                    data-tip-action={keep || selected ? 'close' : undefined}
                    data-tip={
                      keep
                        ? split
                          ? 'Close this item'
                          : 'Close and Keep Pinned'
                        : split
                          ? 'Archive this item'
                          : 'Archive this tab'
                    }
                    onClick={(e) => closeFromRow(e, item.id, keep, today)}
                  >
                    <ArchiveIcon keep={keep} />
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
      {folder && (
        <FolderContents open={open} count={childCount} motion={s.data.settings.animations}>
          {children}
        </FolderContents>
      )}
    </>
  )
}

function BlankHeader() {
  const { space, tab } = current(useUI())
  const [open, setOpen] = useState(false)
  async function move() {
    setOpen(true)
    try {
      const spaces = await request('mainSpaces', undefined)
      const target = await request('menu', {
        items: spaces.map(({ id, name, icon }) => ({ id, label: (textIcon(icon) + ' ' + name).trim() })),
      })
      if (target) await request('transferTabs', { spaceId: target, active: tab?.id })
    } catch (error) {
      notifyError(error)
    } finally {
      setOpen(false)
    }
  }
  return (
    <header className="blank-header">
      This Window
      {!!space.today.length && (
        <button className={open ? 'opened' : ''} title="Move to main window" onClick={() => void move()}>
          Move to…
        </button>
      )}
    </header>
  )
}

function NewTabRow({ spaceId, adding }: { spaceId: ID; adding: boolean }) {
  const s = useUI()
  const [hovering, hover] = useState(false)
  const [command, hold] = useState(false)
  const enabled =
    s.data.settings.offerPasteAndGo === true &&
    s.platform === 'darwin' &&
    s.options.mode === 'browser' &&
    s.spaceId === spaceId &&
    s.focused &&
    !s.panel
  useEffect(() => {
    if (!hovering || !enabled) return
    // Focus may still belong to the page underneath the stationary
    // pointer. Track its modifier changes as well as the sidebar's.
    const off = window.arc.on('linkKeys', (keys) => hold(!!keys.commandOnly))
    const key = (e: globalThis.KeyboardEvent) =>
      hold(e.metaKey && !e.shiftKey && !e.ctrlKey && !e.altKey)
    const release = () => hold(false)
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', key, true)
    window.addEventListener('blur', release)
    return () => {
      off()
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keyup', key, true)
      window.removeEventListener('blur', release)
      release()
    }
  }, [enabled, hovering])
  const change = usePasteURLHint(enabled && hovering && command)
  const paste = change !== null
  return (
    <button
      className={'side-row new-tab' + (adding ? ' current' : '')}
      id={ringId(spaceId, null)}
      aria-pressed={adding}
      onMouseEnter={(e) => {
        if (!enabled) return
        hover(true)
        hold(e.metaKey && !e.shiftKey && !e.ctrlKey && !e.altKey)
      }}
      onMouseLeave={() => hover(false)}
      onMouseDown={(e) => {
        // Keep the search and selection intact if the pointer slides off.
        if (adding && e.button === 0) e.preventDefault()
        press(e)
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (paste && e.metaKey && !e.altKey && !e.shiftKey && !e.ctrlKey) void pasteAndGo(change)
        else openBar()
      }}
      aria-label={paste ? 'Paste and Go' : 'New Tab'}
    >
      <span className="row-icon">
        {paste ? <ClipboardPaste size={16} aria-hidden /> : <PlusIcon size={20} />}
      </span>
      <span className="new-tab-label">{paste ? 'Paste and Go' : 'New Tab'}</span>
      <Keys action={paste ? 'paste' : 'newTab'} />
    </button>
  )
}

function SpaceRows({ space, positions }: { space: Space; positions: Map<ID, number> }) {
  const s = useUI()
  const { tab } = current({ ...s, spaceId: space.id })
  const blank = s.options.mode === 'blank'
  const incognito = s.options.mode === 'incognito'
  const editing = s.editing?.space && s.editing.id === space.id
  const compact = !blank && !incognito && !editing && hiddenSpaceHeader(s.data, space)
  const showSpace = !compact && (!incognito || space.pinned.length > 0 || s.data.spaces.length > 1)
  const collapsed = pinsCollapsed(s.data, space, s.layout)
  const { today } = space
  const adding = choosingNewTab(s) && space.id === s.spaceId
  const collapsedPreview =
    collapsed && tab && s.concealedPin !== tab.id && locate(s.data, tab.id, space.id)?.zone === 'pinned'
  const { list, rows } = useVisibleRows(s, space, tab?.id, !!collapsed, !!collapsedPreview, positions)

  function entries(slices: SidebarSlice[], isToday = false): ReactNode {
    return slices.map((slice) => {
      if ('from' in slice)
        return (
          <div
            key={'gap-' + slice.from}
            aria-hidden="true"
            className="sidebar-row-gap"
            data-first-stop={slice.first}
            data-last-stop={slice.last}
            style={{ flex: 'none', height: slice.count * sidebarPitch - sidebarGap }}
          />
        )
      const { id, depth, heading, children } = slice.line
      if (heading)
        return <GroupHeading key={'group-' + id} group={heading} first={id} spaceId={space.id} />
      return (
        <Row key={id} item={s.data.items[id]} today={isToday} depth={depth} childCount={children}>
          {children > 0 ? entries(slice.nested) : undefined}
        </Row>
      )
    })
  }
  return (
    <div className={compact ? 'space-list compact' : 'space-list'} ref={list}>
      {blank ? (
        <BlankHeader />
      ) : (
        showSpace && <SpaceHeader space={space} showingPin={!!collapsedPreview} />
      )}
      <TabViewport space={space} active={tab?.id} adding={adding} positions={positions}>
        <div
          className={
            'pinned' +
            (s.drag?.target?.zone === 'pinned' && !s.drag.over && !s.drag.collapsedHeader
              ? ' drop-zone'
              : '')
          }
        >
          {entries(rows.pinned)}
        </div>
        {(incognito || !!today.length || s.instant?.spaceId === space.id) && (
          <TodayDivider space={space} />
        )}
        <div
          className={'today' + (s.drag?.target?.zone === 'today' && !s.drag.over ? ' drop-zone' : '')}
        >
          <NewTabRow spaceId={space.id} adding={adding} />
          {s.instant?.spaceId === space.id && (
            <InstantRow job={s.instant} current={s.instant.active && !adding} />
          )}
          {entries(rows.today, true)}
        </div>
      </TabViewport>
    </div>
  )
}
function SpaceList({ journey, extensions }: { journey?: PageJourney; extensions?: ReactNode }) {
  const s = useUI()
  const { space } = current(s)
  const positions = useRef(new Map<ID, number>()).current
  const blank = s.options.mode === 'blank'
  const index = s.data.spaces.findIndex((sp) => sp.id === s.spaceId)
  const drafting = s.panel?.kind === 'newSpace'
  const scroll = useRef<HTMLDivElement>(null)
  const next = journey?.kind === 'space' ? s.data.spaces.find((sp) => sp.id === journey.id) : undefined
  const changeProfile = next && next.profileId !== space.profileId
  const palette =
    next &&
    themeValues(
      next.theme,
      s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
      { systemDark: s.systemDark, focused: s.focused },
    )
  return (
    <div
      ref={scroll}
      id="sidebar-stops"
      className="space-deck"
      onContextMenu={(e) => {
        if (
          blank ||
          e.defaultPrevented ||
          (e.target as Element).closest('input,.favorite,.side-row:not(.new-tab)')
        )
          return
        e.preventDefault()
        void openSpaceMenu(space.id, 'sidebar', e.currentTarget)
      }}
      onDoubleClick={(e) => {
        if (!(e.target as Element).closest('button,input,.side-row')) openBar()
      }}
      onMouseDown={(e) => {
        if (!(e.target as Element).closest('button,.side-row,.favorite,input'))
          update((d) => {
            d.multi = []
          })
      }}
    >
      <SpaceMotion
        deck={scroll}
        lifting={!!s.drag}
        space={space}
        index={index}
        motion={
          s.data.settings.animations &&
          !drafting &&
          !journey &&
          !s.drag?.external &&
          (!s.layout.sidebarHidden || s.edge)
        }
      />
      {extensions}
      {!blank && !changeProfile && <Favorites />}
      <div className="page-track">
        <div className="space-page outgoing">
          {!blank && changeProfile && <Favorites />}
          <SpaceRows space={space} positions={positions} />
        </div>
        {next && (
          <PreviewSpace.Provider value={next}>
            <div
              className="space-page incoming"
              style={palette?.style as CSSProperties}
              inert
              aria-hidden
            >
              {changeProfile && <Favorites />}
              <SpaceRows space={next} positions={positions} />
            </div>
          </PreviewSpace.Provider>
        )}
      </div>
    </div>
  )
}

function SidebarDivider({ width }: { width: number }) {
  const [max, setMax] = useState(() => Math.min(innerWidth / 2, MAX_WIDTH))
  useEffect(() => {
    const updateLimit = () => setMax(Math.min(innerWidth / 2, MAX_WIDTH))
    window.addEventListener('resize', updateLimit)
    updateLimit()
    return () => window.removeEventListener('resize', updateLimit)
  }, [])
  return (
    <div
      className="sidebar-resize"
      role="separator"
      aria-label="Resize Sidebar"
      aria-orientation="vertical"
      aria-valuemin={MIN_WIDTH}
      aria-valuemax={max}
      aria-valuenow={Math.min(max, width)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        update((d) => {
          const width = sidebarDrag(
            d.layout.sidebarWidth,
            (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1),
            0,
            innerWidth,
            false,
          ).width
          d.layout.sidebarWidth = width
        })
      }}
      onPointerDown={resize}
      onDoubleClick={() =>
        update((d) => {
          d.layout.sidebarWidth = DEFAULT_WIDTH
        })
      }
    />
  )
}

function resize(e: PointerEvent<HTMLDivElement>) {
  if (e.button !== 0) return
  e.preventDefault()
  const start = get().layout.sidebarWidth
  // Read the painted edge before resizing-sidebar cancels transitions.
  const edge = e.currentTarget.parentElement!.getBoundingClientRect().right
  const pointer = e.clientX
  const id = e.pointerId
  e.currentTarget.setPointerCapture(id)
  // Hold a reveal under the pointer. A click without travel should
  // let the rest of the reveal play when the button is released.
  const slide = e.currentTarget.closest('.sidebar-toggling')
  const held = slide
    ? [...slide.querySelectorAll(':scope > :is(.sidebar, .panes, .empty-lift)')]
        .flatMap((el) => el.getAnimations())
        .filter((a) => a instanceof CSSTransition)
    : []
  for (const a of held) a.pause()
  let last = e.timeStamp
  let x = pointer
  let snapped = Math.round(edge) === DEFAULT_WIDTH
  let canSnap = edge > DEFAULT_WIDTH
  if (!held.length) document.body.classList.add('resizing-sidebar')
  function move(ev: globalThis.PointerEvent) {
    if (ev.pointerId !== id || ev.clientX === x) return
    if (held.length) {
      held.length = 0
      document.body.classList.add('resizing-sidebar')
    }
    const speed = (1000 * (ev.clientX - x)) / Math.max(1, ev.timeStamp - last)
    last = ev.timeStamp
    x = ev.clientX
    if (edge + x - pointer >= DEFAULT_WIDTH) canSnap = true
    const next = sidebarDrag(start, x - pointer, speed, innerWidth, canSnap, edge)
    const near = !next.hidden && next.width === DEFAULT_WIDTH && canSnap && Math.abs(speed) < 50
    if (near && !snapped) pulse('snap')
    snapped = near
    update((d) => {
      d.layout.sidebarWidth = next.width
      d.layout.sidebarHidden = next.hidden
      d.edge = false
    })
  }
  function up(event: globalThis.PointerEvent | FocusEvent) {
    if ('pointerId' in event) {
      if (event.pointerId !== id) return
      if (event.type === 'pointerup') move(event)
    }
    for (const a of held) if (a.playState === 'paused') a.play()
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    window.removeEventListener('blur', up)
    document.body.classList.remove('resizing-sidebar')
    const { layout, data, platform } = get()
    if (!layout.sidebarHidden || data.settings.sidebarHintSeen) return
    const mac = platform === 'darwin'
    const key = shortcutText(keyFor('sidebar', data.settings.shortcuts, mac), mac)
    if (!key) return
    update((s) => {
      s.data.settings.sidebarHintSeen = true
    })
    showToast({ message: 'You can use', sidebarKey: key })
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  window.addEventListener('blur', up)
}

export function Sidebar({ journey, movingLights }: { journey?: PageJourney; movingLights?: boolean }) {
  useLiveCalendars()
  const s = useUI()
  const { page, profile } = current(s)
  const pins = useSidebarPins(profile)
  const drafting = s.panel?.kind === 'newSpace'
  const origin =
    drafting &&
    themeValues(
      current(s).space.theme,
      s.data.settings.appearance === 'auto' ? s.dark : s.data.settings.appearance === 'dark',
      { systemDark: s.systemDark, focused: s.focused },
    )
  const sidebar = useRef<HTMLElement>(null)
  const rowClicks = useRowDoubleClick()
  useLayoutEffect(() => {
    if (!s.data.settings.animations) stopSprings()
    return stopSprings
  }, [s.data.settings.animations])
  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'INPUT' || e.altKey || e.metaKey || e.ctrlKey) return
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
    const start = e.target as HTMLElement
    if (!start.matches('.side-row,.favorite')) return
    const next = nextSidebarStop(sidebar.current!, start, e.key === 'ArrowDown')
    if (!next) return
    e.preventDefault()
    const { missing } = next
    if (!missing) return next.row.focus()
    update((state) => {
      state.sidebarReveal = { spaceId: state.spaceId, id: missing }
    })
    requestAnimationFrame(() => {
      if (document.activeElement !== start) return
      sidebar.current
        ?.querySelector<HTMLElement>('.outgoing [data-item="' + CSS.escape(missing) + '"]')
        ?.focus({ preventScroll: true })
    })
  }
  const toolbar = usesToolbar(s)
  return (
    <aside
      ref={sidebar}
      {...rowClicks}
      data-toolbar={toolbar}
      className={'sidebar' + (drafting ? ' draft-origin' : '')}
      inert={drafting || !!s.library}
      aria-label="Sidebar"
      aria-hidden={drafting || !!s.library || undefined}
      onKeyDown={key}
      style={origin ? (origin.style as CSSProperties) : undefined}
    >
      <div className="sidebar-paper" aria-hidden />
      {drafting ? <div className="window-header" /> : <WindowHeader movingLights={movingLights} />}
      {!toolbar && (
        <div className="url-wrap">
          {s.sidebarRing ? (
            <SidebarSearch />
          ) : (
            <Address page={page} pins={pins.inline} count={pins.count} />
          )}
        </div>
      )}
      <SpaceList journey={journey} extensions={pins.grid} />
      {!drafting && <JoinCard />}
      <Shelf />
      {!drafting && <BuildBanner />}
      {drafting ? <div className="sidebar-footer" /> : <Dock journey={journey} />}
      {journey?.kind === 'end' && s.options.mode === 'browser' && <NewSpaceEdge />}
      <SidebarDivider width={s.layout.sidebarWidth} />
    </aside>
  )
}

export function DragPreview() {
  const s = useUI()
  if (!s.drag?.rowWidth) return null
  const { ids } = s.drag
  const item = s.data.items[ids[0]]
  if (!item) return null
  const count = current(s).profile.favorites.length
  const firstFavorite = s.drag.slot !== undefined && count === 0 && item.kind === 'tab'
  const targetWidth = firstFavorite
    ? Math.max(47, item.pages.length * 20 + 4)
    : s.drag.slot !== undefined && count
      ? favoriteGrid(
          Math.min(s.layout.sidebarWidth, innerWidth / 2),
          count + (s.drag.tileWidth ? 0 : 1),
        ).frame(0, devicePixelRatio).width
      : undefined
  const page = item.kind === 'tab' ? activePage(item) : undefined
  const dev = page && developer(page, s)
  const tile = s.drag.tileWidth ?? targetWidth
  const icon = page ? (
    <Favicon placeholder {...page} icon={item.icon ?? page.pane?.icon} />
  ) : (
    <FolderIcon />
  )
  return (
    <DragLift
      key={ids[0]}
      drag={s.drag}
      source={{ width: tile ?? s.drag.rowWidth, height: tile ? 47 : 36 }}
      className={
        tile ? ' favorite-drag' + (firstFavorite ? ' first-favorite' : '') : dev ? ' developer' : ''
      }
      label={
        <>
          <div className="row-icon">{icon}</div>
          <span className="row-title truncate">{titleOf(item)}</span>
        </>
      }
    >
      {tile && item.kind === 'tab' && page ? (
        item.icon ? (
          <Favicon placeholder {...(page.home ?? page)} icon={item.icon} />
        ) : (
          item.pages.map((p) => (
            <Favicon placeholder key={p.id} {...(p.home ?? p)} icon={p.pane?.icon} />
          ))
        )
      ) : (
        <>
          <div className="row-icon">{icon}</div>
          <span className="row-title truncate">
            {titleOf(item)}
            {dev && page && <small className="truncate">{displayURL(page.url)}</small>}
          </span>
          {dev && ids.length === 1 && current(s).tab?.id === item.id && <DeveloperHighlight />}
          {ids.length === 1 && page && (
            <span className="drag-close" aria-hidden>
              <ArchiveIcon keep={!!page.home} />
            </span>
          )}
          {ids.length > 1 && <b>{ids.length}</b>}
        </>
      )}
    </DragLift>
  )
}
