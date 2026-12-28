import { readArchive } from '../../shared/archivePatches'
import { littleArchivePage } from '../../shared/urls'
import { SymbolMark } from '../common/SymbolMark'
import { ArchiveMark } from '../common/ArchiveMark'
import { DialogSheet } from '../common/DialogSheet'
import { memo, useMemo, useEffect, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, Folder, Gift, Undo2, Trash2, X } from 'lucide-react'
import { imageDownload, downloadMatches, type DownloadCursor } from '../../shared/downloads'
import type { ArchiveEntry, ArchiveFolder, Download } from '../../shared/types'
import { activePage, hasArchive, titleOf } from '../../shared/workspace'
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
import { libraryPages as pages } from '../../shared/libraryPages'
import { RailIcon } from './RailIcon'
import { Favicon } from '../common/Icons'
import { DownloadRow } from './DownloadRow'
import { useMediaPreview } from './MediaPreview'
import { execute } from '../browser/actions'
import { focusContent, previewArchive, restoreEntry } from '../browser/navigation'
import { ArchiveRows } from './ArchiveRows'
import { LibrarySpaces } from './LibrarySpaces'
import { BoostList, Documents } from './Collections'
import { Media } from './Media'
import { sourceMenu } from './mediaSources'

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

function EmptyArchive({ query }: { query: string }) {
  const [more, explain] = useState(false)
  const close = () => explain(false)
  return (
    <>
      <Empty icon={<ArchiveMark size={60} />} title={query ? 'No matching tabs' : undefined}>
        {query ? (
          'Try another search or filter.'
        ) : (
          <>
            Hover your mouse over a tab and press the × to archive it.
            <button className="archive-learn" onClick={() => explain(true)}>
              Learn more
            </button>
          </>
        )}
      </Empty>
      {more && (
        <DialogSheet
          variant="info"
          title="Archived Tabs"
          action="Done"
          onCancel={close}
          onConfirm={close}
        >
          <p>
            Closed Today tabs go to the Archive. Click a title to preview a page or use the arrow to
            restore it. You can change when inactive tabs are archived in Settings under Profiles.
          </p>
        </DialogSheet>
      )}
    </>
  )
}

const ArchiveList = memo(function ArchiveList({ query, choices }: Filter) {
  const archive = useUI((s) => s.data.archive)
  const folders = useUI((s) => s.data.archiveFolders)
  const rows = useMemo(
    () => (folders?.length ? [...folders, ...archive].sort((a, b) => b.when - a.when) : archive),
    [folders, archive],
  )
  const profile = useUI((s) => current(s).profile.id)
  const items = useMemo(() => {
    const auto = choices.includes('auto')
    const manual = choices.includes('manual')
    const spaces = choices.filter((v) => v !== 'auto' && v !== 'manual')
    return rows.filter((entry) => {
      if (entry.profileId !== profile) return false
      if (auto !== manual && auto !== (entry.reason === 'auto')) return false
      const place = entry.reason === 'little' ? 'little' : entry.from.spaceId
      if (spaces.length && !spaces.includes(place)) return false
      if (!query) return true
      if (!('tab' in entry)) return entry.name.toLowerCase().includes(query)
      return (titleOf(entry.tab) + ' ' + entry.tab.pages.map((p) => p.title + ' ' + p.url).join(' '))
        .toLowerCase()
        .includes(query)
    })
  }, [rows, profile, query, choices])
  function remove(item: ArchiveEntry | ArchiveFolder) {
    organize('Clear Archive', (d) => {
      if ('tab' in item) d.data.archive = readArchive(d.data).filter((entry) => entry.id !== item.id)
      else if (d.data.archiveFolders)
        d.data.archiveFolders = d.data.archiveFolders.filter((folder) => folder.id !== item.id)
    })
  }
  async function menu(entry: ArchiveEntry | ArchiveFolder) {
    const answer = await request('menu', {
      items: [
        { id: 'restore', label: 'Restore' },
        ...(littleArchivePage(entry) ? [{ id: 'little', label: 'Restore in Little Arc' }] : []),
        { id: 'remove', label: 'Delete' },
      ],
    })
    if (answer === 'restore') restoreEntry(entry.id)
    if (answer === 'little') restoreEntry(entry.id, 'little')
    if (answer === 'remove') remove(entry)
  }
  if (!items.length) return <EmptyArchive query={query} />
  return (
    <ArchiveRows key={JSON.stringify([profile, query, choices])} items={items} day={day}>
      {(item) => {
        const tab = 'tab' in item ? item.tab : undefined
        const page = tab && activePage(tab)
        const title = 'tab' in item ? titleOf(item.tab) : item.name
        return (
          <div
            className="library-row"
            onContextMenu={(e) => {
              e.preventDefault()
              void menu(item)
            }}
          >
            <button
              onClick={(event) =>
                page ? previewArchive(item.id, event.currentTarget) : restoreEntry(item.id)
              }
              className="row-info"
              title={page?.url ?? 'Restore Folder'}
            >
              <i className="archive-image">
                {page ? (
                  <Favicon {...page} icon={tab?.icon} />
                ) : 'icon' in item && item.icon ? (
                  <SymbolMark icon={item.icon} size={16} />
                ) : (
                  <Folder size={16} />
                )}
              </i>
              <span className="truncate">
                {title}
                <small className="truncate">
                  {page?.url.replace(/^https?:\/\/(?:www\.)?/, '') ?? 'Folder'}
                </small>
              </span>
            </button>
            <div className="row-actions">
              <IconButton label="Delete from Archive" onClick={() => remove(item)}>
                <SystemSymbol name="libraryTrash">
                  <Trash2 size={16} />
                </SystemSymbol>
              </IconButton>
              <IconButton
                label={page ? 'Restore Tab' : 'Restore Folder'}
                onClick={() => restoreEntry(item.id)}
              >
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

function Downloads(props: Filter) {
  const profiles = useUI((s) => s.data.profiles.map((p) => p.id).join(','))
  return <DownloadList key={JSON.stringify([props.query, props.choices, profiles])} {...props} />
}

// The shelf only holds recent downloads. Keep older records in this
// Library view and ask SQLite for more when the scroll edge approaches.
function DownloadList({ query, choices }: Filter) {
  const s = useUI()
  const [older, append] = useState<Download[]>([])
  // Keep the cursor even after Hide from Arc removes the last recent
  // row. Its timestamp and ID still describe the page boundary in SQLite.
  const [before, advance] = useState<DownloadCursor | null | undefined>(() => s.downloads.at(-1))
  const end = before === null
  const edge = useRef<HTMLDivElement>(null)
  const [failed, fail] = useState(false)
  const removed = useRef(new Set<string>())
  const items = useMemo(() => {
    const recent = s.downloads.filter(
      (item) => (!choices.length || choices.includes(item.profileId)) && downloadMatches(item, query),
    )
    const seen = new Set(recent.map((d) => d.id))
    return [...recent, ...older.filter((d) => !seen.has(d.id) && downloadMatches(d, query))]
  }, [s.downloads, choices, query, older])
  const images = useMemo(() => items.filter(imageDownload), [items])
  const [moreFor, found] = useState<string>()
  const { selected, select, preview, origin, last, seeking } = useMediaPreview(
    images,
    (item) => void request('downloadMenu', item.id).catch(notifyError),
    ({ id, profileId }, op) => {
      if (op === 'drag') void request('download', { id, op }).catch(notifyError)
      else void request('previewDownload', { id, profileId, open: true }).catch(notifyError)
    },
    moreFor,
  )
  useEffect(
    () =>
      window.arc.on('downloadLinks', (updates) => {
        const byId = new Map(updates.map((item) => [item.id, item]))
        append((rows) => rows.map((row) => byId.get(row.id) ?? row))
      }),
    [],
  )
  useEffect(
    () =>
      window.arc.on('removeDownload', (ids) => {
        for (const id of Array.isArray(ids) ? ids : [ids]) removed.current.add(id)
        append((rows) => rows.filter((d) => !removed.current.has(d.id)))
      }),
    [],
  )
  // Only inspect metadata for the next image in this Profile. Never
  // open a file or append intervening pages just to enable the button.
  useEffect(() => {
    if (!last || !before || failed) {
      found(undefined)
      return
    }
    let disposed = false
    async function check(cursor: DownloadCursor, current: Download) {
      for (;;) {
        const page = await request('downloadPage', {
          profiles: [current.profileId],
          query,
          firstImage: true,
          before: { id: cursor.id, started: cursor.started },
        })
        if (disposed) return
        const hit = page.items[0]
        if (hit && !removed.current.has(hit.id)) return found(current.id)
        if (!page.next) return found(undefined)
        cursor = page.next
      }
    }
    void check(before, last).catch(() => {
      if (!disposed) found(undefined)
    })
    return () => {
      disposed = true
    }
  }, [before, query, last, failed, older])

  const empty = !items.length
  const seekProfile = seeking ? last?.profileId : undefined
  useEffect(() => {
    const holder = edge.current
    if (!holder || end || failed) return
    let disposed = false
    async function load() {
      let cursor = before
      const rows: Download[] = []
      do {
        const { items: batch, next } = await request('downloadPage', {
          profiles: choices,
          query,
          before: cursor ? { id: cursor.id, started: cursor.started } : undefined,
        })
        if (disposed) return
        rows.push(...batch)
        cursor = next
        // Load one page for a scroll. For an explicit Next Image,
        // render once after reaching the requested picture.
        if (
          !seekProfile ||
          batch.some(
            (d) => d.profileId === seekProfile && !removed.current.has(d.id) && imageDownload(d),
          )
        )
          break
      } while (cursor)
      advance(cursor ?? null)
      append((list) => list.concat(rows.filter((d) => !removed.current.has(d.id))))
    }
    const start = () =>
      void load().catch(() => {
        if (!disposed) fail(true)
      })
    const observer = new IntersectionObserver(
      (events) => {
        // Chromium can deliver both sides of a crossing together.
        if (!events.at(-1)?.isIntersecting || disposed) return
        observer.disconnect()
        start()
      },
      { root: holder.closest('.library-scroll'), rootMargin: '500px' },
    )
    if (seekProfile) start()
    else observer.observe(holder)
    return () => {
      disposed = true
      observer.disconnect()
    }
  }, [before, query, choices, end, failed, empty, seekProfile])
  const more = !end && (
    <div ref={edge} className="downloads-more">
      {failed ? (
        <button onClick={() => fail(false)}>Try loading older downloads again</button>
      ) : (
        <span role="status">Loading older downloads…</span>
      )}
    </div>
  )
  if (empty && !end) return more
  if (empty)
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
      <ArchiveRows items={items} day={day} label="Downloads" groupByDay={!query} selected={selected}>
        {(item) => (
          <DownloadRow item={item} preview={select} origin={selected === item.id ? origin : undefined} />
        )}
      </ArchiveRows>
      {more}
      {preview}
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
  function chip(id: string, label: string, icon?: string) {
    const active = choices.includes(id)
    return (
      <button
        key={id}
        aria-pressed={active}
        className="filter-chip"
        onClick={() => {
          if (active) return change(choices.filter((c) => c !== id))
          const opposite = archive && (id === 'auto' ? 'manual' : id === 'manual' ? 'auto' : undefined)
          change([...choices.filter((c) => c !== opposite), id])
        }}
      >
        {icon && <SymbolMark icon={icon} size={13} />}
        <span className="truncate">{label}</span>
      </button>
    )
  }
  return (
    <div className="library-filters">
      <div className="row">
        <strong>{archive ? 'Filter Archived Tabs' : 'Filter Downloads…'}</strong>
        <i className="spacer" />
        {!!choices.length && archive && (
          <button className="clear-choices" onClick={() => change([])}>
            Reset Filters
          </button>
        )}
        <button className="filters-done" onClick={close}>
          Done
        </button>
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
              .map((sp) => chip(sp.id, sp.name, sp.icon))}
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
      {!!choices.length && !archive && (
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
  // A 67 pt slot includes the two-point gap and a point for the
  // label's baseline. The title and footer reserve another 104 pt.
  const short = '(max-height: ' + (104 + 67 * shown.length) + 'px)'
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
          {
            id: 'clearArchive',
            label: 'Clear Archive…',
            disabled: !hasArchive(s.data, current(s).profile.id),
          },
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
          <IconButton
            label="Back to Sidebar"
            data-dock="exit"
            data-tip="Exit Library"
            className="library-back"
            action="library"
            onClick={close}
          >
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
