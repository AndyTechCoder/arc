import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Archive,
  ArrowDownToLine,
  ArrowLeft,
  Columns3,
  Download as DownloadIcon,
  File,
  Gift,
  Image,
  ListFilter,
  PackageOpen,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { ArchiveEntry, Download, ID } from '../../shared/types'
import { activePage, titleOf } from '../../shared/workspace'
import { displayURL } from '../../shared/urls'
import {
  current,
  notifyError,
  organize,
  request,
  showLibrary,
  useUI,
  type LibrarySection,
} from '../store'
import { IconButton, Lights } from '../common/Controls'
import { BoostIcon, EaselIcon, Favicon } from '../common/Icons'
import { DownloadControls, sizeText } from '../sidebar/Shelf'
import { execute } from '../browser/actions'
import { focusContent, restoreEntry } from '../browser/navigation'
import { LibrarySpaces } from './LibrarySpaces'
import { BoostList, Documents, Media } from './Collections'

const pages = [
  ['media', 'Media', Image],
  ['downloads', 'Downloads', ArrowDownToLine],
  ['documents', 'Easels', EaselIcon],
  ['spaces', 'Spaces', Columns3],
  ['boosts', 'Boosts', BoostIcon],
  ['archive', 'Archived Tabs', Archive],
] as const

function close() {
  showLibrary()
  focusContent()
}

function day(ms: number) {
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  const d = new Date(ms)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString(undefined, {
    month: 'long',
    day: 'numeric',
    ...(today.getFullYear() !== d.getFullYear() ? { year: 'numeric' } : {}),
  })
}

export function Empty({
  icon,
  title = 'Nothing here yet!',
  children,
}: {
  icon: ReactNode
  title?: string
  children?: ReactNode
}) {
  return (
    <div className="empty-library">
      {icon}
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  )
}

function Grouped<T extends { id: ID }>({
  items,
  date,
  children,
}: {
  items: T[]
  date: (t: T) => number
  children: (t: T) => ReactNode
}) {
  return (
    <div className="day-list">
      {items.map((item, i) => {
        const label = day(date(item))
        return (
          <div className="day-item" key={item.id}>
            {(!i || day(date(items[i - 1])) !== label) && <h4>{label}</h4>}
            {children(item)}
          </div>
        )
      })}
    </div>
  )
}

type Filter = { query: string; choices: string[] }

function ArchiveList({ query, choices }: Filter) {
  const s = useUI()
  const { profile } = current(s)
  const auto = choices.includes('auto')
  const manual = choices.includes('manual')
  const spaces = choices.filter((v) => v !== 'auto' && v !== 'manual')
  const items = s.data.archive.filter((entry) => {
    if (entry.profileId !== profile.id) return false
    if (auto !== manual && auto !== (entry.reason === 'auto')) return false
    const place = entry.reason === 'little' ? 'little' : entry.from.spaceId
    if (spaces.length && !spaces.includes(place)) return false
    return (titleOf(entry.tab) + ' ' + entry.tab.pages.map((p) => p.url).join(' '))
      .toLowerCase()
      .includes(query)
  })
  function remove(id: string) {
    organize((d) => {
      d.data.archive = d.data.archive.filter((entry) => entry.id !== id)
    })
  }
  async function menu(entry: ArchiveEntry) {
    const answer = await request('menu', {
      items: [
        { id: 'restore', label: 'Restore Tab' },
        { id: 'copy', label: 'Copy URL' },
        {},
        { id: 'remove', label: 'Delete from Archive' },
      ],
    })
    if (answer === 'restore') restoreEntry(entry.id)
    if (answer === 'copy') await request('clipboard', { text: activePage(entry.tab).url })
    if (answer === 'remove') remove(entry.id)
  }
  if (!items.length)
    return (
      <Empty
        icon={<PackageOpen size={40} />}
        title={query || choices.length ? 'No matching tabs' : 'Nothing here yet!'}
      >
        {query || choices.length
          ? 'Try another search or filter.'
          : 'Come back after you’ve closed a few tabs.'}
      </Empty>
    )
  return (
    <Grouped items={items} date={(item) => item.when}>
      {(item) => {
        const page = activePage(item.tab)
        const title = titleOf(item.tab)
        return (
          <div
            className="library-row"
            onContextMenu={(e) => {
              e.preventDefault()
              void menu(item)
            }}
          >
            <button onClick={() => restoreEntry(item.id)} className="row-info" title={page.url}>
              <i className="archive-image">
                <Favicon {...page} icon={item.tab.icon} />
              </i>
              <span className="truncate">
                {title}
                <small className="truncate">{page.url.replace(/^https?:\/\/(?:www\.)?/, '')}</small>
              </span>
            </button>
            <div className="row-actions">
              <IconButton label="Delete from Archive" onClick={() => remove(item.id)}>
                <Trash2 size={15} />
              </IconButton>
              <IconButton label="Restore Tab" onClick={() => restoreEntry(item.id)}>
                <RotateCcw size={16} />
              </IconButton>
            </div>
          </div>
        )
      }}
    </Grouped>
  )
}

function Downloads({ query, choices }: Filter) {
  const s = useUI()
  const items = s.downloads.filter(
    (item) =>
      (!choices.length || choices.includes(item.profileId)) &&
      (item.name + ' ' + item.source).toLowerCase().includes(query),
  )
  function run(d: Download, op: 'open' | 'show' | 'drag' | 'remove') {
    void request('download', { id: d.id, op }).catch(notifyError)
  }
  async function menu(d: Download) {
    const ready = d.state === 'completed'
    const answer = await request('menu', {
      items: [
        { id: 'open', label: 'Open', disabled: !ready },
        {
          id: 'show',
          label: s.platform === 'darwin' ? 'Show in Finder' : 'Show in Folder',
          disabled: !ready,
        },
        { id: 'copy', label: 'Copy Download Link' },
        {},
        {
          id: 'remove',
          label: 'Remove from List',
          disabled: ['progressing', 'paused'].includes(d.state),
        },
      ],
    })
    if (answer === 'copy') await request('clipboard', { text: d.source })
    if (answer === 'open' || answer === 'show' || answer === 'remove') run(d, answer)
  }
  if (!items.length)
    return (
      <Empty
        icon={<DownloadIcon size={40} />}
        title={query ? 'No matching downloads' : 'Nothing here yet!'}
      >
        {query ? 'Try another search.' : 'Come back after you’ve found some cool stuff to save.'}
      </Empty>
    )
  return (
    <Grouped items={items} date={(d) => d.started}>
      {(d) => (
        <div
          className="library-row download-row"
          onContextMenu={(e) => {
            e.preventDefault()
            void menu(d)
          }}
        >
          <button
            className="row-info"
            title={d.path || d.source}
            draggable={d.state === 'completed'}
            onDragStart={(e) => {
              e.preventDefault()
              run(d, 'drag')
            }}
            onClick={() => run(d, 'open')}
          >
            <i className="archive-image">
              <File size={16} />
            </i>
            <span className="truncate">
              {d.name}
              <small className="truncate">
                {d.state === 'completed'
                  ? sizeText(d.bytes) + ' · ' + displayURL(d.source)
                  : d.state === 'progressing'
                    ? sizeText(d.bytes) + ' of ' + (d.size ? sizeText(d.size) : 'unknown size')
                    : d.state}
              </small>
            </span>
          </button>
          <div className="row-actions">
            <DownloadControls download={d} />
          </div>
          {(d.state === 'progressing' || d.state === 'paused') && d.size > 0 && (
            <i
              className="download-track"
              style={{ width: Math.min(100, (d.bytes * 100) / d.size) + '%' }}
            />
          )}
        </div>
      )}
    </Grouped>
  )
}

function Filters({
  archive,
  choices,
  change,
  close,
}: {
  archive: boolean
  choices: string[]
  change: (values: string[]) => void
  close: () => void
}) {
  const state = useUI()
  function chip(id: string, label: string) {
    const active = choices.includes(id)
    return (
      <button
        key={id}
        aria-pressed={active}
        className="filter-chip"
        onClick={() => change(active ? choices.filter((c) => c !== id) : [...choices, id])}
      >
        {label}
      </button>
    )
  }
  return (
    <div className="library-filters">
      <div className="row">
        <strong>{archive ? 'Filter Archived Tabs' : 'Filter Downloads…'}</strong>
        <i className="spacer" />
        <button onClick={close}>Done</button>
      </div>
      {archive ? (
        <>
          <p>How was the tab closed?</p>
          <div className="chips">
            {chip('auto', 'Auto-Closed')}
            {chip('manual', 'Manually Closed')}
          </div>
          <p>Where was the tab?</p>
          <div className="chips">
            {chip('little', 'Little Arc')}
            {state.data.spaces
              .filter((space) => space.profileId === current(state).profile.id)
              .map((sp) => chip(sp.id, (sp.icon + ' ' + sp.name).trim()))}
          </div>
        </>
      ) : (
        <>
          <p>Profiles</p>
          <div className="chips">
            {state.data.profiles.map((profile) => chip(profile.id, profile.name))}
          </div>
        </>
      )}
      {!!choices.length && (
        <button className="filter-reset" onClick={() => change([])}>
          Reset Filters
        </button>
      )}
    </div>
  )
}

function Collection({ section }: { section: LibrarySection }) {
  const [text, change] = useState('')
  const [filters, toggle] = useState(false)
  const [choices, select] = useState<string[]>([])
  const canFilter = ['archive', 'downloads'].includes(section)
  const query = text.trim().toLowerCase()
  const name = section === 'archive' ? 'Archive' : (pages.find(([id]) => section === id)?.[1] ?? '')
  return (
    <div className="library-collection">
      {filters ? (
        <Filters
          archive={section === 'archive'}
          choices={choices}
          change={select}
          close={() => toggle(false)}
        />
      ) : (
        <div className="library-tools">
          <label>
            <Search size={15} />
            <input
              autoFocus
              placeholder={'Search ' + name + '…'}
              aria-label={'Search ' + name}
              value={text}
              onChange={(e) => change(e.target.value)}
            />
            {text && (
              <button aria-label="Clear search" onClick={() => change('')}>
                <X size={13} />
              </button>
            )}
          </label>
          {canFilter && (
            <button
              className={'filter-button' + (choices.length ? ' filtering' : '')}
              onClick={() => toggle(true)}
            >
              <ListFilter size={14} />
              Filter
            </button>
          )}
        </div>
      )}
      <div className="library-scroll">
        {section === 'archive' && <ArchiveList query={query} choices={choices} />}
        {section === 'downloads' && <Downloads query={query} choices={choices} />}
        {section === 'media' && <Media query={query} />}
        {section === 'boosts' && <BoostList query={query} />}
        {section === 'documents' && <Documents query={query} />}
      </div>
    </div>
  )
}

export function Library() {
  const s = useUI()
  const section = s.library
  const wheel = useRef({ delta: 0, last: 0 })
  useEffect(() => {
    if (section === 'spaces')
      document.querySelector<HTMLElement>('.library-back')?.focus({ preventScroll: true })
  }, [section])
  if (!section) return null
  async function context(id: string) {
    if (id === 'archive') {
      const answer = await request('menu', {
        items: [
          { id: 'history', label: 'View History' },
          {},
          { id: 'clearArchive', label: 'Clear Archive…' },
        ],
      })
      if (answer) execute(answer)
    } else if (id === 'downloads') {
      const answer = await request('menu', { items: [{ id: 'open', label: 'Open Downloads Folder' }] })
      if (answer) void request('openDownloads', current().profile.id)
    } else if (id === 'documents') {
      const answer = await request('menu', {
        items: [
          { id: 'newEasel', label: 'New Easel' },
          { id: 'newNote', label: 'New Note' },
        ],
      })
      if (answer) execute(answer)
    }
  }
  return (
    <aside
      className={'library library-' + section}
      aria-label="Library"
      onWheel={(e) => {
        if (section === 'spaces' || Math.abs(e.deltaY) > Math.abs(e.deltaX)) return
        const now = performance.now()
        if (now - wheel.current.last > 170) wheel.current.delta = 0
        wheel.current.last = now
        wheel.current.delta += e.deltaX
        if (wheel.current.delta > 85) close()
      }}
    >
      <div className="library-rail">
        <div className="library-titlebar">
          <Lights />
        </div>
        <div className="rail-controls">
          {pages
            .filter(
              ([id]) =>
                !['blank', 'incognito'].includes(s.options.mode) ||
                ['media', 'downloads', 'documents'].includes(id),
            )
            .map(([id, title, Icon]) => (
              <button
                key={id}
                className="library-button"
                aria-pressed={section === id}
                onClick={() => showLibrary(id)}
                onContextMenu={(e) => {
                  e.preventDefault()
                  void context(id)
                }}
              >
                <i>
                  <Icon size={19} strokeWidth={2} />
                </i>
                {title}
              </button>
            ))}
        </div>
        <div className="rail-bottom">
          <IconButton label="Back to Sidebar" className="library-back" action="library" onClick={close}>
            <ArrowLeft size={19} />
          </IconButton>
          <IconButton label="Getting Started" onClick={() => execute('help')}>
            <Gift size={17} />
          </IconButton>
        </div>
      </div>
      {section === 'spaces' ? <LibrarySpaces /> : <Collection section={section} key={section} />}
    </aside>
  )
}
