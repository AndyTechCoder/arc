import { readArchive } from '../../shared/archivePatches'
import { textIcon } from '../../shared/symbols'
import { memo, useMemo, useEffect, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, File, Gift, Ellipsis, PackageOpen, Undo2, Trash2, X } from 'lucide-react'
import { downloadMatches, type DownloadCursor } from '../../shared/downloads'
import type { ArchiveEntry, Download } from '../../shared/types'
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
import { SystemSymbol } from '../common/SystemSymbol'
import { RailIcon } from './RailIcon'
import { Favicon } from '../common/Icons'
import { DownloadControls, sizeText } from '../sidebar/Shelf'
import { execute } from '../browser/actions'
import { focusContent, restoreEntry } from '../browser/navigation'
import { ArchiveRows } from './ArchiveRows'
import { LibrarySpaces } from './LibrarySpaces'
import { BoostList, Documents } from './Collections'
import { Media } from './Media'
import { sourceMenu } from './mediaSources'

const pages = [
  ['media', 'Media'],
  ['downloads', 'Downloads'],
  ['documents', 'Easels'],
  ['spaces', 'Spaces'],
  ['boosts', 'Boosts'],
  ['archive', 'Archived Tabs'],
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

type Filter = { query: string; choices: string[] }

const ArchiveList = memo(function ArchiveList({ query, choices }: Filter) {
  const archive = useUI((s) => s.data.archive)
  const profile = useUI((s) => current(s).profile.id)
  const items = useMemo(() => {
    const auto = choices.includes('auto')
    const manual = choices.includes('manual')
    const spaces = choices.filter((v) => v !== 'auto' && v !== 'manual')
    return archive.filter((entry) => {
      if (entry.profileId !== profile) return false
      if (auto !== manual && auto !== (entry.reason === 'auto')) return false
      const place = entry.reason === 'little' ? 'little' : entry.from.spaceId
      if (spaces.length && !spaces.includes(place)) return false
      if (!query) return true
      return (titleOf(entry.tab) + ' ' + entry.tab.pages.map((p) => p.url).join(' '))
        .toLowerCase()
        .includes(query)
    })
  }, [archive, profile, query, choices])
  function remove(id: string) {
    organize('Clear Archive', (d) => {
      d.data.archive = readArchive(d.data).filter((entry) => entry.id !== id)
    })
  }
  async function menu(entry: ArchiveEntry) {
    const answer = await request('menu', {
      items: [
        { id: 'restore', label: 'Restore' },
        { id: 'remove', label: 'Delete' },
      ],
    })
    if (answer === 'restore') restoreEntry(entry.id)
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
    <ArchiveRows key={JSON.stringify([profile, query, choices])} items={items} day={day}>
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
                <SystemSymbol name="libraryTrash">
                  <Trash2 size={16} />
                </SystemSymbol>
              </IconButton>
              <IconButton label="Restore Tab" onClick={() => restoreEntry(item.id)}>
                <SystemSymbol name="libraryRestore">
                  <Undo2 size={17} />
                </SystemSymbol>
              </IconButton>
            </div>
          </div>
        )
      }}
    </ArchiveRows>
  )
})

function LibraryFileIcon({ item }: { item: Download }) {
  const holder = useRef<HTMLElement>(null)
  const [image, setImage] = useState<string>()
  useEffect(() => {
    let active = true
    const el = holder.current!
    if (item.state !== 'completed' || !item.path) return
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        seen.disconnect()
        void request('downloadIcon', item.id)
          .then((url) => {
            if (active) setImage(url)
          })
          .catch(() => {})
      },
      { root: el.closest('.library-scroll'), rootMargin: '56px' },
    )
    seen.observe(el)
    return () => {
      active = false
      seen.disconnect()
    }
  }, [item.id, item.state, item.path])
  return (
    <i className="archive-image" ref={holder}>
      {image ? <img width="24" height="24" draggable={false} alt="" src={image} /> : <File size={19} />}
    </i>
  )
}

function Downloads(props: Filter) {
  const oldest = useUI((s) => s.downloads.at(-1)?.id)
  const profiles = useUI((s) => s.data.profiles.map((p) => p.id).join(','))
  return <DownloadList key={JSON.stringify([props.query, props.choices, profiles, oldest])} {...props} />
}

// The shelf only holds recent downloads. Keep older records in this
// Library view and ask SQLite for more when the scroll edge approaches.
function DownloadList({ query, choices }: Filter) {
  const s = useUI()
  const [older, append] = useState<Download[]>([])
  const [end, stop] = useState(false)
  const edge = useRef<HTMLDivElement>(null)
  const [failed, fail] = useState(false)
  const before = useRef<DownloadCursor | undefined>(s.downloads.at(-1))
  const removed = useRef(new Set<string>())
  const items = useMemo(() => {
    const recent = s.downloads.filter(
      (item) => (!choices.length || choices.includes(item.profileId)) && downloadMatches(item, query),
    )
    const seen = new Set(recent.map((d) => d.id))
    return [...recent, ...older.filter((d) => !seen.has(d.id))]
  }, [s.downloads, choices, query, older])
  useEffect(
    () =>
      window.arc.on('removeDownload', (id) => {
        removed.current.add(id)
        append((rows) => rows.filter((d) => d.id !== id))
      }),
    [],
  )
  useEffect(() => {
    const holder = edge.current
    if (!holder || end || failed) return
    let disposed = false
    const observer = new IntersectionObserver(
      ([event]) => {
        if (!event?.isIntersecting || disposed) return
        observer.disconnect()
        const cursor = before.current
        void request('downloadPage', {
          profiles: choices,
          query,
          before: cursor && { id: cursor.id, started: cursor.started },
        })
          .then(({ items: batch, next }) => {
            if (disposed) return
            before.current = next
            append((list) => list.concat(batch.filter((d) => !removed.current.has(d.id))))
            if (!next) stop(true)
          })
          .catch(() => {
            if (!disposed) fail(true)
          })
      },
      { root: holder.closest('.library-scroll'), rootMargin: '500px' },
    )
    observer.observe(holder)
    return () => {
      disposed = true
      observer.disconnect()
    }
  }, [older, query, choices, end, failed])
  const more = !end && (
    <div ref={edge} className="downloads-more">
      {failed ? (
        <button onClick={() => fail(false)}>Try loading older downloads again</button>
      ) : (
        <span role="status">Loading older downloads…</span>
      )}
    </div>
  )
  function run(d: Download, op: 'open' | 'show' | 'drag' | 'remove') {
    void request('download', { id: d.id, op }).catch(notifyError)
  }
  async function menu(d: Download) {
    const ready = d.state === 'completed' && !!d.path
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
  if (!items.length && !end) return more
  if (!items.length)
    return (
      <Empty
        icon={
          <span className="library-empty-glyph">
            <SystemSymbol name="emptyDownloads">
              <svg
                width={48}
                height={48}
                viewBox="0 0 48 48"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden
              >
                <circle cx="24" cy="24" r="22" strokeWidth="3.8" />
                <path d="M24 13v21m-9-9 9 9 9-9" strokeWidth="3.35" />
              </svg>
            </SystemSymbol>
          </span>
        }
        title={query ? 'No matching downloads' : 'Nothing here yet!'}
      >
        {query ? 'Try another search.' : 'Come back after you’ve found some cool stuff to save.'}
      </Empty>
    )
  return (
    <>
      <ArchiveRows items={items} day={day} label="Downloads">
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
              draggable={d.state === 'completed' && !!d.path}
              onDragStart={(e) => {
                e.preventDefault()
                run(d, 'drag')
              }}
              onClick={() => (d.imported ? void menu(d) : run(d, 'open'))}
            >
              <LibraryFileIcon item={d} />
              <span className="truncate">
                {d.name}
                <small className="truncate">
                  {d.state === 'completed'
                    ? (d.imported ? 'From Arc · ' : '') +
                      sizeText(d.bytes) +
                      ' · ' +
                      displayURL(d.source)
                    : d.state === 'progressing'
                      ? sizeText(d.bytes) + ' of ' + (d.size ? sizeText(d.size) : 'unknown size')
                      : d.state}
                </small>
              </span>
            </button>
            <div className="row-actions">
              {d.state === 'paused' || d.state === 'progressing' ? (
                <DownloadControls download={d} />
              ) : (
                <IconButton label="More" aria-haspopup="menu" onClick={() => void menu(d)}>
                  <SystemSymbol name="libraryMore">
                    <Ellipsis size={17} strokeWidth={3} />
                  </SystemSymbol>
                </IconButton>
              )}
            </div>
            {(d.state === 'progressing' || d.state === 'paused') && d.size > 0 && (
              <i
                className="download-track"
                style={{ width: Math.min(100, (d.bytes * 100) / d.size) + '%' }}
              />
            )}
          </div>
        )}
      </ArchiveRows>
      {more}
    </>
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
              .map((sp) => chip(sp.id, (textIcon(sp.icon) + ' ' + sp.name).trim()))}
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
            <SystemSymbol name="librarySearch">
              <svg
                aria-hidden
                width="15"
                height="15"
                viewBox="0 0 15 15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
              >
                <circle cx="6.35" cy="6.35" r="5.5" />
                <path d="M10.4 10.4 14.1 14.1" />
              </svg>
            </SystemSymbol>
            <input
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
              <SystemSymbol name="libraryFilter">
                <svg
                  aria-hidden
                  width="15"
                  height="15"
                  viewBox="0 0 15 15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.22"
                  strokeLinecap="round"
                >
                  <circle cx="7.5" cy="7.5" r="6.85" />
                  <path d="M3.8 5.15h7.4M5.15 7.5h4.7M6.6 9.85h1.8" />
                </svg>
              </SystemSymbol>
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

export function Library({ section, movingLights }: { section: LibrarySection; movingLights?: boolean }) {
  const s = useUI()
  useEffect(() => {
    if (!s.library) return
    const control = section === 'spaces' ? '.library-back' : '.library-tools input'
    document.querySelector<HTMLElement>(control)?.focus({ preventScroll: true })
  }, [section, s.library])
  const limited = ['blank', 'incognito'].includes(s.options.mode)
  const shown = limited ? pages.slice(0, 3) : pages
  const short = '(max-height: ' + (96 + 64 * shown.length) + 'px)'
  const [compact, setCompact] = useState(() => matchMedia(short).matches)
  useLayoutEffect(() => {
    const media = matchMedia(short)
    const resize = () => setCompact(media.matches)
    resize()
    media.addEventListener('change', resize)
    return () => media.removeEventListener('change', resize)
  }, [short])
  async function context(id: string) {
    if (id === 'media') await sourceMenu().catch(notifyError)
    else if (id === 'archive') {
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
      aria-label={s.library ? 'Library' : undefined}
      inert={!s.library}
      aria-hidden={!s.library || undefined}
    >
      <div className="library-window-grip" aria-hidden />
      <div className="library-rail">
        <div className="library-titlebar">
          <Lights custom={movingLights} />
        </div>
        <div
          className={'rail-controls' + (compact ? ' rail-compact' : '')}
          style={{ maxHeight: shown.length * 100 }}
        >
          {shown.map(([id, title]) => (
            <button
              key={id}
              className="library-button"
              aria-label={title}
              data-tip={compact ? title : undefined}
              aria-pressed={section === id}
              onClick={() => showLibrary(id)}
              onContextMenu={(e) => {
                e.preventDefault()
                void context(id)
              }}
            >
              <RailIcon page={id} selected={section === id} animate={s.data.settings.animations} />
              <span>{title}</span>
            </button>
          ))}
        </div>
        <div className="rail-bottom">
          <IconButton label="Back to Sidebar" className="library-back" action="library" onClick={close}>
            <SystemSymbol name="libraryBack">
              <ArrowLeft size={19} strokeWidth={2.35} />
            </SystemSymbol>
          </IconButton>
          <IconButton label="Share Arc Rebuilt" onClick={() => execute('shareArc')}>
            <SystemSymbol name="libraryGift">
              <Gift size={18} strokeWidth={2.25} />
            </SystemSymbol>
          </IconButton>
        </div>
      </div>
      {section === 'spaces' ? <LibrarySpaces /> : <Collection section={section} key={section} />}
    </aside>
  )
}
