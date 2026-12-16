import {
  useEffect,
  useState,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type WheelEvent,
} from 'react'
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Minus,
  RotateCcw,
  Search,
  Volume2,
  VolumeX,
  Star,
  X,
} from 'lucide-react'
import type { ID, SidebarItem, Space, Tab } from '../../shared/types'
import {
  activePage,
  DEFAULT_WIDTH,
  descendants,
  locate,
  tabById,
  tabsIn,
  titleOf,
} from '../../shared/workspace'
import {
  current,
  get,
  organize,
  peekOn,
  present,
  toast,
  update,
  useUI,
  request,
  notifyError,
} from '../store'
import { LineEdit, IconButton, Keys } from '../common/Controls'
import { ArchiveIcon, Favicon, FolderIcon, LibraryIcon, PlusIcon } from '../common/Icons'
import { Address, WindowHeader } from '../browser/Toolbar'
import {
  closeTabs,
  editItem,
  focusSpace,
  focusTab,
  joinTabs,
  moveSpace,
  openBar,
  openURL,
  resetTab,
  separate,
} from '../browser/navigation'
import { duplicateTab, execute } from '../browser/actions'
import { itemMenu } from './context'
import { beginDrag, indicator } from './drag'
import { Shelf } from './Shelf'
import { usePreviewHover } from './previewHover'

function select(event: MouseEvent, id: ID, pageId?: ID) {
  event.stopPropagation()
  const { data, multi } = get()
  const { tab, space } = current()
  const target = data.items[id]
  if (event.shiftKey || event.metaKey || event.ctrlKey) {
    const origin = multi[0] ?? tab?.id
    const order = [...tabsIn(data, space, true, true, get().layout)]
    const i = origin ? order.indexOf(origin) : -1
    const j = order.indexOf(id)
    update((s) => {
      if (event.shiftKey && i >= 0 && j >= 0) s.multi = order.slice(Math.min(i, j), Math.max(i, j) + 1)
      else if (s.multi.includes(id)) s.multi = s.multi.filter((item) => item !== id)
      else {
        if (!s.multi.length && tab && tab.id !== id) s.multi.push(tab.id)
        s.multi.push(id)
      }
    })
    return
  }
  if (target.kind === 'folder') {
    update((s) => {
      const folder = s.data.items[id]
      if (folder?.kind === 'folder') s.layout.folders[id] = !(s.layout.folders[id] ?? folder.open)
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
  focusTab(id, pageId)
}

function itemEvents(id: ID) {
  return {
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      void itemMenu(id)
    },
    onPointerDown: (e: PointerEvent<HTMLElement>) => beginDrag(e, id),
    onAuxClick: (e: MouseEvent) => {
      if (e.button === 1 && get().data.items[id]?.kind === 'tab') closeTabs([id])
    },
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget) return
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        ;(e.currentTarget as HTMLElement).click()
      }
      if (e.key === 'Backspace') closeTabs([id])
      if (e.key === 'F2') editItem(id)
    },
  }
}

function PeekBadge({ id, favorite = false }: { id: ID; favorite?: boolean }) {
  const peek = useUI((s) => peekOn(s, id))
  if (!peek) return null
  return (
    <span className="peek-badge" title={'Peek: ' + peek.title}>
      <Favicon {...peek} size={favorite ? 16 : 12} />
    </span>
  )
}

function Favorite({ item }: { item: Tab }) {
  const s = useUI()
  const page = activePage(item)
  const selected = current(s).tab?.id === item.id
  const status = s.awake[page.id]
  const title = titleOf(item)
  const home = page.home ?? page
  const host = hostOf(home.url)
  const special = ['youtube.com', 'calendar.google.com', 'mail.google.com'].includes(host)
  const music = status?.audible && musicSite(host)
  const split = item.pages.length > 1
  return (
    <div
      data-item={item.id}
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
      title={split ? undefined : title}
      onClick={(e) => select(e, item.id)}
      {...itemEvents(item.id)}
    >
      {split ? (
        <div className={'favorite-panes ' + item.axis}>
          {item.pages.map((part) => (
            <button
              key={part.id}
              data-part={part.id}
              aria-label={part.title}
              title={part.title}
              onClick={(event) => select(event, item.id, part.id)}
            >
              <Favicon {...(part.home ?? part)} size={item.pages.length > 2 ? 12 : 16} />
            </button>
          ))}
        </div>
      ) : (
        <Favicon
          {...home}
          favicon={special ? undefined : home.favicon}
          icon={item.icon}
          size={host === 'youtube.com' ? 21 : host === 'calendar.google.com' ? 20 : 16}
        />
      )}
      {music && (
        <span className="music-particles" aria-hidden>
          <i>♪</i>
          <i>♫</i>
          <i>♪</i>
          <i>♫</i>
          <i>♪</i>
        </span>
      )}
      <PeekBadge id={item.id} favorite />
      {status?.loading && <span className="mini-progress" />}
      {status?.audible && !music && <Volume2 className="fav-sound" size={11} />}
      {status && (
        <button
          className="fav-close row-close"
          aria-label={'Close ' + title}
          onClick={(e) => {
            e.stopPropagation()
            closeTabs([item.id])
          }}
        >
          <Minus size={12} />
        </button>
      )}
    </div>
  )
}

function Favorites() {
  const s = useUI()
  const { profile } = current(s)
  const ids = profile.favorites
  const [actual, measure] = useState(innerWidth)
  useEffect(() => {
    const resized = () => measure(innerWidth)
    window.addEventListener('resize', resized)
    return () => window.removeEventListener('resize', resized)
  }, [])
  const width = Math.min(s.layout.sidebarWidth, actual / 2)
  const drag = s.drag
  const slot = drag?.slot
  const order = slot !== undefined && drag ? favoriteDrop(ids, drag.ids[0], slot).order : ids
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
            <rect x="0" y="0" width="100%" height="100%" rx="12.5" />
          </svg>
          <span className="empty-star">
            <Star strokeWidth={0} size={12} fill="currentColor" />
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
              <X size={12} strokeWidth={2.35} />
            </button>
          )}
        </div>
      ) : (
        ids.map((id) => {
          const item = tabById(s.data, id)
          return (
            item && (
              <div className="favorite-slot" key={id} style={grid.frame(order.indexOf(id))}>
                <Favorite item={item} />
              </div>
            )
          )
        })
      )}
    </div>
  )
}

function SpaceHeader({ space }: { space: Space }) {
  const s = useUI()
  const collapsed = s.layout.collapsed[space.id] ?? space.collapsed
  const editing = s.editing?.space && s.editing.id === space.id
  function save(name: string) {
    organize((d) => {
      d.data.spaces.find((p) => p.id === space.id)!.name = name
    })
  }
  return (
    <div
      className={'space-heading' + (collapsed ? ' collapsed' : '')}
      onContextMenu={(e) => {
        e.preventDefault()
        present({ kind: 'spaceMenu', id: space.id }, e.currentTarget)
      }}
    >
      <button
        className="collapse-space"
        aria-label={collapsed ? 'Expand Pinned Tabs' : 'Collapse Pinned Tabs'}
        onClick={() => execute(collapsed ? 'expandPins' : 'collapsePins')}
      >
        <span className="space-icon">{space.icon || <i />}</span>
        {collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
      </button>
      {editing ? (
        <LineEdit label="Space name" value={space.name} save={save} />
      ) : (
        <button
          className="space-name truncate"
          onClick={() => execute(collapsed ? 'expandPins' : 'collapsePins')}
          onDoubleClick={() => editItem(space.id, true)}
        >
          {space.name}
        </button>
      )}
      <button
        aria-label="Edit Space"
        className="space-edit"
        onClick={(e) => present({ kind: 'spaceMenu', id: space.id }, e.currentTarget.parentElement)}
      >
        Edit <Ellipsis size={14} strokeWidth={2.4} />
      </button>
    </div>
  )
}

import { developer } from '../browser/site'
import {
  favoriteGrid,
  favoriteDrop,
  musicSite,
  MIN_WIDTH,
  MAX_WIDTH,
  sidebarDrag,
} from '../../shared/sidebar'
import { displayURL, hostOf } from '../../shared/urls'

function Row({
  item,
  depth = 0,
  today = false,
}: {
  item: SidebarItem
  depth?: number
  today?: boolean
}) {
  const s = useUI()
  const { tab } = current(s)
  const folder = item.kind === 'folder'
  const open = folder && (s.layout.folders[item.id] ?? item.open)
  const title = titleOf(item)
  const page = !folder && activePage(item)
  const split = !folder && item.pages.length > 1
  const selected = tab?.id === item.id
  const away = page && page.home && page.url !== page.home.url
  const editing = s.editing?.id === item.id
  const status = page ? s.awake[page.id] : undefined
  const isPlaying = status?.audible
  const icon = item.icon
  const dev = today && page && developer(page, s)
  const classes = [
    'side-row',
    selected ? 'current' : '',
    folder ? 'folder' : 'tab',
    s.multi.includes(item.id) ? 'multi' : '',
    split && !item.name ? 'split-tab' : '',
    editing ? 'editing' : '',
    indicator(item.id, s.drag),
    away ? 'away' : '',
    dev ? 'developer' : '',
  ].join(' ')
  const offset = Math.min(depth * 16, 80)
  const nested = folder ? descendants(s.data, item.children) : []
  const children = folder ? (open ? item.children : tab && nested.includes(tab.id) ? [tab.id] : []) : []
  function rename(name: string) {
    organize((d) => {
      const target = d.data.items[item.id]
      if (target) target.name = name
    })
  }
  function reset(e: MouseEvent) {
    if (!away || !page) return
    e.stopPropagation()
    if (e.metaKey || e.ctrlKey) openURL(page.url, { title: page.title, background: true })
    resetTab(item.id, page.id)
    focusTab(item.id)
  }
  return (
    <>
      <div
        className={classes}
        data-item={item.id}
        data-testid={folder ? 'folder' : 'tab'}
        style={{ marginLeft: offset }}
        role="button"
        tabIndex={0}
        aria-label={title}
        aria-pressed={folder ? undefined : selected}
        aria-expanded={folder ? open : undefined}
        {...itemEvents(item.id)}
        onDoubleClick={(e) => {
          e.stopPropagation()
          editItem(item.id)
        }}
        onClick={(e) => {
          if (!editing) select(e, item.id)
        }}
      >
        {split && !item.name && !editing ? (
          item.pages.map((p) => (
            <button
              key={p.id}
              className={'pane-chip' + (p.id === item.activePage ? ' active' : '')}
              onClick={(e) => select(e, item.id, p.id)}
              title={p.title}
            >
              <Favicon {...p} />
              <span className="truncate">{p.title}</span>
            </button>
          ))
        ) : (
          <>
            <span className="row-icon" onClick={reset} title={away ? 'Reset to Pinned URL' : undefined}>
              {folder ? (
                icon ? (
                  <span className="item-emoji">{icon}</span>
                ) : (
                  <FolderIcon
                    open={open}
                    preview={
                      (s.panel?.kind === 'folder' && s.panel.id === item.id) ||
                      s.drag?.target?.folderId === item.id
                    }
                  />
                )
              ) : (
                <Favicon {...((page && (page.home ?? page)) || activePage(item))} icon={icon} />
              )}
              {away && <RotateCcw className="reset-pin" size={15} />}
              {status?.loading && <span className="loader" />}
              {!folder && <PeekBadge id={item.id} />}
            </span>
            {editing ? (
              <LineEdit label={folder ? 'Folder name' : 'Tab name'} value={title} save={rename} />
            ) : (
              <span
                title={folder && s.data.settings.folderPreview ? undefined : title}
                dir="auto"
                className="row-title truncate"
              >
                {title}
                {dev && page && <small className="truncate">{displayURL(page.url)}</small>}
              </span>
            )}
          </>
        )}
        {!editing && (
          <>
            {folder ? (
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
            ) : (
              <>
                {page && (isPlaying || page.muted) && (
                  <button
                    className="row-action visible"
                    aria-label={page.muted ? 'Unmute Tab' : 'Mute Tab'}
                    onClick={(e) => {
                      e.stopPropagation()
                      update((s) => {
                        const t = tabById(s.data, item.id)!
                        activePage(t).muted = !page.muted
                      })
                    }}
                  >
                    {page.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  </button>
                )}
                {(today || !item.sleeping) && (
                  <button
                    className="row-close"
                    aria-label={today ? 'Archive ' + title : 'Close ' + title}
                    onClick={(e) => {
                      e.stopPropagation()
                      closeTabs([item.id])
                    }}
                  >
                    {today ? <ArchiveIcon /> : <Minus size={15} strokeWidth={2.4} />}
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
      {folder && (
        <div className={'folder-contents' + (children.length ? ' open' : '')}>
          <div>
            {children.map((id) => (
              <Row key={id} item={s.data.items[id]} depth={depth + 1} />
            ))}
          </div>
        </div>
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
        items: spaces.map(({ id, name, icon }) => ({ id, label: (icon + ' ' + name).trim() })),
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

function SpaceList() {
  const s = useUI()
  const { space, tab } = current(s)
  const blank = s.options.mode === 'blank'
  const collapsed = s.layout.collapsed[space.id] ?? space.collapsed
  const [pinned, today] = [space.pinned, space.today]
  const prevIndex = useRef(0)
  const index = s.data.spaces.findIndex((sp) => sp.id === s.spaceId)
  const scroll = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const delta = index - prevIndex.current
    prevIndex.current = index
    if (!delta || !s.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches)
      return
    list.current?.animate(
      [
        { opacity: 0.25, transform: 'translateX(' + Math.sign(delta) * 84 + 'px)' },
        { opacity: 1, transform: 'translateX(0)' },
      ],
      { duration: 285, easing: 'cubic-bezier(.16,.86,.28,1)' },
    )
  }, [space.id])
  useEffect(() => {
    if (!tab) return
    const row = scroll.current?.querySelector('.side-row.current')
    row?.scrollIntoView({
      block: 'nearest',
      behavior: s.data.settings.animations ? 'smooth' : 'instant',
    })
  }, [space.id, tab?.id])
  const collapsedPreview = collapsed && tab && locate(s.data, tab.id, space.id)?.zone === 'pinned'
  return (
    <div
      ref={scroll}
      className="space-scroll"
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
      {!blank && <Favorites />}
      <div className="space-list" ref={list}>
        {blank ? <BlankHeader /> : <SpaceHeader space={space} />}
        <div
          className={'pinned' + (s.drag?.target?.zone === 'pinned' && !s.drag.over ? ' drop-zone' : '')}
        >
          {collapsed ? (
            collapsedPreview ? (
              <Row item={tab} />
            ) : null
          ) : (
            pinned.map((id) => <Row key={id} item={s.data.items[id]} />)
          )}
        </div>
        {!!(pinned.length && today.length) && (
          <div className="rule">
            <i />
            <button onClick={() => execute('clearToday')} aria-label="Clear Unpinned Tabs">
              Clear
            </button>
          </div>
        )}
        <div
          className={'today' + (s.drag?.target?.zone === 'today' && !s.drag.over ? ' drop-zone' : '')}
        >
          <button
            className="side-row new-tab"
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={() => openBar()}
            aria-label="New Tab"
          >
            <span className="row-icon">
              <PlusIcon size={17} />
            </span>
            <span>New Tab</span>
            <Keys action="newTab" />
          </button>
          {today.map((id) => (
            <Row key={id} item={s.data.items[id]} today />
          ))}
        </div>
      </div>
    </div>
  )
}

function resize(e: PointerEvent) {
  if (e.button !== 0) return
  e.preventDefault()
  const start = get().layout.sidebarWidth
  const pointer = e.clientX
  let last = e.timeStamp
  let x = pointer
  let canSnap = start > DEFAULT_WIDTH
  document.body.classList.add('resizing-sidebar')
  function move(ev: globalThis.PointerEvent) {
    if (ev.clientX === x) return
    const speed = (1000 * (ev.clientX - x)) / Math.max(1, ev.timeStamp - last)
    last = ev.timeStamp
    x = ev.clientX
    if (start + x - pointer >= DEFAULT_WIDTH) canSnap = true
    const next = sidebarDrag(start, x - pointer, speed, innerWidth, canSnap)
    update((d) => {
      d.layout.sidebarWidth = next.width
      d.layout.sidebarHidden = next.hidden
      d.edge = false
    })
  }
  function up() {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    window.removeEventListener('blur', up)
    document.body.classList.remove('resizing-sidebar')
    if (get().layout.sidebarHidden && !get().data.settings.sidebarHintSeen) {
      update((s) => {
        s.data.settings.sidebarHintSeen = true
      })
      toast(
        'You can use ' +
          (get().platform === 'darwin' ? '⌘S' : 'Ctrl+S') +
          ' to easily show and hide your Sidebar!',
      )
    }
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  window.addEventListener('blur', up)
}

function Footer() {
  const s = useUI()
  return (
    <div className="sidebar-footer">
      <IconButton label="Library" action="library" onClick={() => execute('library')}>
        <LibraryIcon size={18} />
      </IconButton>
      <div className="space-dots">
        {s.options.mode !== 'blank' &&
          s.data.spaces.map((space, i) => (
            <button
              key={space.id}
              aria-label={'Switch to ' + space.name}
              title={space.name + '  ' + (i < 9 ? '⌃' + (i + 1) : '')}
              data-space={space.id}
              className={
                'space-dot' +
                (space.id === s.spaceId ? ' current' : '') +
                (s.drag?.target?.spaceId === space.id && s.spaceId !== space.id ? ' drag-over' : '')
              }
              onClick={() => focusSpace(space.id)}
              onContextMenu={(e) => {
                e.preventDefault()
                present({ kind: 'spaceMenu', id: space.id }, e.currentTarget)
              }}
            >
              {space.icon || <i />}
            </button>
          ))}
      </div>
      <IconButton
        label="Create"
        className={'plus-btn' + (s.panel?.kind === 'plus' ? ' opened' : '')}
        onClick={(e) => {
          if (s.options.mode !== 'blank') present({ kind: 'plus' }, e.currentTarget)
        }}
      >
        <PlusIcon size={19} />
      </IconButton>
    </div>
  )
}

export function Sidebar() {
  usePreviewHover()
  const s = useUI()
  const { page } = current(s)
  const sidebar = useRef<HTMLElement>(null)
  const gesture = useRef({ last: 0, total: 0, done: false })
  function wheel(e: WheelEvent) {
    if (Math.abs(e.deltaX) < Math.abs(e.deltaY) || s.drag) return
    const value = gesture.current
    if (performance.now() - value.last > 180) {
      value.total = 0
      value.done = false
    }
    value.last = performance.now()
    if (value.done) return
    value.total += e.deltaX
    if (Math.abs(value.total) > 60) {
      value.done = true
      moveSpace(Math.sign(value.total), false)
    }
  }
  function key(e: KeyboardEvent) {
    if ((e.target as HTMLElement).tagName === 'INPUT' || e.altKey || e.metaKey || e.ctrlKey) return
    if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
    const all = [...sidebar.current!.querySelectorAll<HTMLElement>('.side-row,.favorite')]
    const idx = all.indexOf(e.target as HTMLElement)
    if (idx === -1) return
    e.preventDefault()
    all[(idx + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length].focus()
  }
  return (
    <aside
      ref={sidebar}
      className="sidebar"
      aria-label="Sidebar"
      onWheel={wheel}
      onKeyDown={key}
      onMouseLeave={() => {
        if (get().edge && !get().panel && !get().drag && !get().editing)
          update((d) => {
            d.edge = false
          })
      }}
    >
      <WindowHeader />
      {!s.layout.toolbar && (
        <div className="url-wrap">
          <Address page={page} />
        </div>
      )}
      <SpaceList />
      <Shelf />
      <Footer />
      <div
        className="sidebar-resize"
        role="separator"
        aria-label="Resize Sidebar"
        aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={Math.min(innerWidth / 2, MAX_WIDTH)}
        aria-valuenow={Math.min(innerWidth / 2, s.layout.sidebarWidth)}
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
    </aside>
  )
}

export function DragPreview() {
  const s = useUI()
  if (!s.drag) return null
  const { x, y, dx, dy, ids } = s.drag
  const item = s.data.items[ids[0]]
  if (!item) return null
  const count = current(s).profile.favorites.length
  const targetWidth =
    s.drag.slot !== undefined && count
      ? favoriteGrid(
          Math.min(s.layout.sidebarWidth, innerWidth / 2),
          count + (s.drag.tileWidth ? 0 : 1),
        ).frame(0).width
      : undefined
  const width = s.drag.tileWidth ?? targetWidth
  if (width && item.kind === 'tab')
    return (
      <div
        className="drag-preview favorite-drag"
        style={{
          width,
          left: x - (s.drag.tileWidth ? dx : width / 2),
          top: y - (s.drag.tileWidth ? dy : 23.5),
        }}
      >
        {item.pages.map((p) => (
          <Favicon key={p.id} {...(p.home ?? p)} icon={item.icon} />
        ))}
      </div>
    )
  return (
    <div
      className={'drag-preview' + (s.drag.split ? ' split' : '')}
      style={{ left: x - Math.min(dx, 170), top: y - dy }}
    >
      {item.kind === 'tab' ? <Favicon {...activePage(item)} icon={item.icon} /> : <FolderIcon />}
      <span className="truncate">{titleOf(item)}</span>
      {ids.length > 1 && <b>{ids.length}</b>}
    </div>
  )
}
