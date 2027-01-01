import { readArchive } from '../../shared/archivePatches'
import { littleArchivePage } from '../../shared/urls'
import { SymbolMark } from '../common/SymbolMark'
import { ArchiveMark } from '../common/ArchiveMark'
import { DialogSheet } from '../common/DialogSheet'
import { memo, useMemo, useEffect, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, Folder, Gift, Undo2, Trash2, X } from 'lucide-react'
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
import { useDownloadHistory } from './useDownloadHistory'
import { execute } from '../browser/actions'
import { focusContent, previewArchive, restoreEntry } from '../browser/navigation'
import { LibraryRows } from './LibraryRows'
import { LibrarySpaces } from './LibrarySpaces'
import { BoostList, Documents } from './Collections'
import { Media } from './Media'
import { sourceMenu } from './mediaSources'

function close() {
  showLibrary()
  focusContent()
}

export function Empty({
  icon,
  title = 'Nothing here yet!',
  children,
}: {
  icon: ReactNode
  title?: string | null
  children?: ReactNode
}) {
  return (
    <div className="empty-library">
      {icon}
      {title && <strong>{title}</strong>}
      <p>{children}</p>
    </div>
  )
}

// Arc has one source per page. The Archive can narrow that source
// independently by how the tab was closed.
type Selection = { reason?: 'auto' | 'manual'; source?: string }
type Filter = { search: string; choices: Selection }

const archived = (entry: ArchiveEntry | ArchiveFolder) => entry.when
const downloaded = (entry: Download) => entry.started

function NoResults({ search }: { search: string }) {
  return (
    <>
      No results found for “<bdi>{search}</bdi>”
    </>
  )
}

function EmptyArchive({ search }: { search: string }) {
  const [more, explain] = useState(false)
  const close = () => explain(false)
  return (
    <>
      <Empty icon={<ArchiveMark size={60} />} title={search ? null : undefined}>
        {search ? (
          <NoResults search={search} />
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

const ArchiveList = memo(function ArchiveList({ search, choices }: Filter) {
  const query = search.toLowerCase()
  const archive = useUI((s) => s.data.archive)
  const folders = useUI((s) => s.data.archiveFolders)
  const rows = useMemo(
    () => (folders?.length ? [...folders, ...archive].sort((a, b) => b.when - a.when) : archive),
    [folders, archive],
  )
  const profile = useUI((s) => current(s).profile.id)
  const items = useMemo(() => {
    const { reason, source } = choices
    return rows.filter((entry) => {
      if (entry.profileId !== profile) return false
      if (reason && (reason === 'auto') !== (entry.reason === 'auto')) return false
      const place = entry.reason === 'little' ? 'little' : entry.from.spaceId
      if (source && source !== place) return false
      if (!query) return true
      if (!('tab' in entry)) return entry.name.toLowerCase().includes(query)
      return (
        titleOf(entry.tab) +
        ' ' +
        entry.tab.pages
          .map((p) => p.title + ' ' + p.url + (p.pane?.name ? ' ' + p.pane.name : ''))
          .join(' ')
      )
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
  if (!items.length) return <EmptyArchive search={search} />
  return (
    <LibraryRows
      key={JSON.stringify([profile, query, choices])}
      items={items}
      date={query ? undefined : archived}
    >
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
                  <Favicon
                    {...page}
                    icon={tab?.icon ?? page.pane?.icon}
                    fallback={<span aria-hidden className="archive-placeholder" />}
                  />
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
    </LibraryRows>
  )
})

function Downloads(props: Filter) {
  const profiles = useUI((s) => s.data.profiles.map((p) => p.id).join(','))
  return (
    <DownloadList
      key={JSON.stringify([props.search.toLowerCase(), props.choices.source, profiles])}
      {...props}
    />
  )
}

function DownloadList({ search, choices }: Filter) {
  const query = search.toLowerCase()
  const { items, end, failed, edge, retry, selected, select, origin, preview } = useDownloadHistory(
    query,
    choices.source,
  )
  const empty = !items.length
  const more = !end && (
    <div ref={edge} className="downloads-more">
      {failed ? (
        <button onClick={retry}>Try loading older downloads again</button>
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
        title={query ? null : undefined}
      >
        {query ? <NoResults search={search} /> : 'Come back after you’ve found some cool stuff to save.'}
      </Empty>
    )
  return (
    <>
      <LibraryRows
        items={items}
        label="Downloads"
        date={query ? undefined : downloaded}
        selected={selected}
      >
        {(item) => (
          <DownloadRow item={item} preview={select} origin={selected === item.id ? origin : undefined} />
        )}
      </LibraryRows>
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
  choices: Selection
  change: (values: Selection) => void
  close: () => void
}) {
  const state = useUI()
  function chip<K extends keyof Selection>(
    field: K,
    id: Selection[K] & string,
    label: string,
    icon?: string,
  ) {
    const active = choices[field] === id
    return (
      <button
        key={id}
        aria-pressed={active}
        className="filter-chip"
        onClick={() => change({ ...choices, [field]: active ? undefined : id })}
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
        {(choices.reason || choices.source) && (
          <button className="clear-choices" onClick={() => change({})}>
            Reset Filters
          </button>
        )}
        <button className="filters-done" autoFocus onClick={close}>
          Done
        </button>
      </div>
      {archive ? (
        <>
          <p>How was the tab closed?</p>
          <div className="chips">
            {chip('reason', 'auto', 'Auto-Closed')}
            {chip('reason', 'manual', 'Manually Closed')}
          </div>
          <p>Where was the tab?</p>
          <div className="chips">
            {chip('source', 'little', 'Little Arc')}
            {state.data.spaces
              .filter((space) => space.profileId === current(state).profile.id)
              .map((sp) => chip('source', sp.id, sp.name, sp.icon))}
          </div>
        </>
      ) : (
        <>
          <p>Profiles</p>
          <div className="chips">
            {state.data.profiles.map((profile) => chip('source', profile.id, profile.name))}
          </div>
        </>
      )}
    </div>
  )
}

function Collection({ section }: { section: LibrarySection }) {
  const [text, change] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const [filters, toggle] = useState(false)
  const [choices, select] = useState<Selection>({})
  const scroll = useRef<HTMLDivElement>(null)
  const canFilter = ['archive', 'downloads'].includes(section)
  const search = text.trim()
  const query = search.toLowerCase()
  // A new search starts at the most recent match. Live updates to the
  // same query keep the reader's place. LibraryRows handles its own anchor.
  useLayoutEffect(() => {
    if (!canFilter) scroll.current!.scrollTop = 0
  }, [query, canFilter])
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
              autoFocus
              ref={field}
              placeholder={'Search ' + name + '…'}
              aria-label={'Search ' + name}
              value={text}
              onChange={(e) => change(e.target.value)}
            />
            {text && (
              <button
                aria-label="Clear search"
                onClick={() => {
                  change('')
                  field.current?.focus({ preventScroll: true })
                }}
              >
                <X size={13} />
              </button>
            )}
          </label>
          {canFilter && (
            <button
              className={'filter-button' + (choices.reason || choices.source ? ' filtering' : '')}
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
              <span className="filter-title">Filter</span>
            </button>
          )}
        </div>
      )}
      <div ref={scroll} className="library-scroll">
        {section === 'archive' && <ArchiveList search={search} choices={choices} />}
        {section === 'downloads' && <Downloads search={search} choices={choices} />}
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
