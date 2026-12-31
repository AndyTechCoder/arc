import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Plus, Search } from 'lucide-react'
import { folderTabs, previewAge, previewFrame, recentTarget, services } from '../../shared/preview'
import { appCardFrame } from '../../shared/appPreview'
import { lastActive } from '../../shared/tabTimes'
import { activePage } from '../../shared/workspace'
import type { HistoryEntry, Page, Tab } from '../../shared/types'
import { current, dismiss, get, request, useUI, type Panel } from '../store'
import { Favicon } from '../common/Icons'
import { SystemSymbol } from '../common/SystemSymbol'
import { closeTabs, focusTab, joinTabs, openURL } from '../browser/navigation'
import { copyPages, duplicateTab, execute } from '../browser/actions'

type Preview = Extract<Panel, { kind: 'folder' | 'recentPages' }>
type Modifiers = Pick<MouseEvent, 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'>

async function contextMenu(e: MouseEvent, tab: Tab) {
  e.preventDefault()
  const card = e.currentTarget.closest<HTMLElement>('.tab-preview')
  if (!card) return
  card.dataset.menu = '1'
  const active = get().panel
  const target = current().tab
  try {
    const id = await request('menu', {
      items: [
        { id: 'copy', label: 'Copy URL', key: 'Mod+Shift+C' },
        { id: 'split', label: 'Open in Split View' },
        { id: 'duplicate', label: 'Duplicate' },
        {},
        { id: 'archive', label: 'Archive Tab' },
      ],
    })
    if (!id || get().panel !== active || !get().data.items[tab.id]) return
    dismiss()
    if (id === 'copy') void copyPages([activePage(tab)])
    if (id === 'archive') closeTabs([tab.id], true)
    if (id === 'duplicate') duplicateTab(tab.id)
    if (id === 'split') {
      if (!target || target.id === tab.id) {
        focusTab(tab.id)
        execute('split')
      } else joinTabs(target.id, tab.id, 'horizontal')
    }
  } finally {
    delete card.dataset.menu
  }
}

interface Row {
  title: string
  stamp: number
  page: Page | HistoryEntry
  tab?: Tab
}
function choose(row: Row, keys: Modifiers) {
  const { tab, title, page } = row
  const target = current().tab
  dismiss()
  if (keys.altKey && target && tab && target.id !== tab.id) {
    joinTabs(target.id, tab.id, 'horizontal')
  } else if (keys.metaKey || keys.ctrlKey) {
    openURL(page.url, { title, background: true })
  } else if (tab) focusTab(tab.id)
  else openURL(page.url, { title, axis: keys.altKey ? 'horizontal' : undefined })
}

export function TabPreview({ panel }: { panel: Preview }) {
  const { id } = panel
  const state = useUI()
  const { profile } = current(state)
  const service = panel.kind === 'recentPages' ? panel.service : undefined
  const descriptor = service && services[service]
  const [index, setIndex] = useState(0)
  const [term, setTerm] = useState('')
  const [preview, setPreview] = useState<{ profileId: string; address: string; pages: HistoryEntry[] }>()
  const address = useMemo(
    () => service && recentTarget(state.data, state.spaceId, { id, profileId: profile.id, service }),
    [id, service, profile.id, state.data, state.spaceId],
  )
  const pages =
    preview?.profileId === profile.id && preview.address === address ? preview.pages : undefined
  const list = useRef<HTMLDivElement>(null)
  const folder = state.data.items[id]
  const all = useMemo(() => folderTabs(state.data, id), [state.data, id])
  const entries = term ? folderTabs(state.data, id, term) : all
  const rows: Row[] = service
    ? (pages ?? []).map((page) => ({ title: page.title, page, stamp: page.lastVisit }))
    : entries.map(({ page, tab, title }) => ({ title, page, tab, stamp: lastActive(state.data, tab) }))
  const selected = Math.max(0, Math.min(index, rows.length - 1))
  const root = document.querySelector<HTMLElement>('.sidebar')
  const source = root?.querySelector<HTMLElement>('[data-item="' + CSS.escape(id) + '"]')
  const anchor = state.anchor ?? source?.getBoundingClientRect()
  const right = root?.getBoundingClientRect().right ?? state.layout.sidebarWidth
  const center = anchor ? anchor.y + anchor.height / 2 : innerHeight / 2
  const tile = service && profile.favorites.includes(id) ? anchor : undefined
  const frame = service
    ? appCardFrame(
        right,
        center,
        rows.length ? Math.min(320, 44 + 45 * rows.length) : 64,
        innerWidth,
        innerHeight,
        tile,
      )
    : previewFrame(right, center, all.length, innerWidth, innerHeight)
  const valid =
    folder &&
    source &&
    (panel.kind === 'recentPages'
      ? !!address
      : folder.kind === 'folder' &&
        (!panel.hover ||
          (state.data.settings.folderPreview && !(state.layout.folders[id] ?? folder.open))))
  useEffect(() => {
    if (!valid && get().panel === panel) dismiss()
  }, [valid, panel])
  useEffect(() => {
    if (!service || !address) return
    let closed = false
    void request('recentPreview', { id, profileId: profile.id, service }).then((pages) => {
      if (!closed) setPreview({ profileId: profile.id, address, pages })
    })
    const stop = window.arc.on('historyChanged', (target) => {
      if (target === profile.id && get().panel === panel) dismiss()
    })
    return () => {
      closed = true
      stop()
    }
  }, [id, service, address, profile.id, panel])
  if (!valid || (service && !pages)) return null
  function keys(e: KeyboardEvent) {
    if (!rows.length || e.nativeEvent.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      choose(rows[selected], e)
      return
    }
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    const next = (selected + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length
    setIndex(next)
    list.current?.children[next]?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div
      className={'tab-preview' + (service ? ' recent-pages' : ' folder-preview')}
      data-favorite={tile ? '' : undefined}
      style={frame}
      role="dialog"
      aria-label={descriptor ? 'Recent ' + descriptor.name + ' Pages' : 'Preview Folder'}
      onKeyDown={keys}
    >
      {!descriptor ? (
        <label className="preview-search">
          <span className="preview-magnifier">
            <SystemSymbol name="previewSearch">
              <Search strokeWidth={2.2} size={13} aria-hidden />
            </SystemSymbol>
          </span>
          <input
            autoFocus
            spellCheck={false}
            autoComplete="off"
            aria-label="Search folder"
            role="combobox"
            aria-controls="preview-results"
            aria-expanded={true}
            aria-activedescendant={rows.length ? 'preview-result-' + selected : undefined}
            placeholder={'Search ' + (folder.name || 'Folder') + '…'}
            value={term}
            onChange={(e) => {
              setTerm(e.target.value)
              setIndex(0)
              if (list.current) list.current.scrollTop = 0
            }}
          />
        </label>
      ) : rows.length ? (
        <div className="preview-heading">
          <span>Recent {descriptor.name} Pages</span>
          <button
            aria-label={'New on ' + descriptor.name}
            onClick={() => {
              dismiss()
              openURL(descriptor.create)
            }}
          >
            <Plus size={15} />
          </button>
        </div>
      ) : null}
      <div
        className="preview-results"
        ref={list}
        id="preview-results"
        role="listbox"
        aria-label={descriptor?.name ?? folder.name}
      >
        {rows.map((row, i) => (
          <button
            id={'preview-result-' + i}
            role="option"
            title={descriptor ? undefined : row.title}
            key={row.tab?.id ?? row.page.url}
            tabIndex={-1}
            aria-selected={!descriptor && i === selected}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => choose(row, e)}
            onAuxClick={(e) => {
              if (e.button === 1) choose(row, { ...e, ctrlKey: true })
            }}
            onContextMenu={(e) => {
              if (row.tab) void contextMenu(e, row.tab)
            }}
          >
            <Favicon {...row.page} icon={row.tab?.icon ?? (row.tab && activePage(row.tab).pane?.icon)} />
            <span>
              <span dir="auto" className="truncate">
                {row.title}
              </span>
              {row.stamp > 0 && <small>{previewAge(row.stamp)}</small>}
            </span>
          </button>
        ))}
        {!rows.length && (
          <div className="preview-empty">
            {descriptor ? (
              <button
                title={'Create on ' + descriptor.name}
                onClick={() => {
                  dismiss()
                  openURL(descriptor.create)
                }}
              >
                {descriptor.empty}
              </button>
            ) : term ? (
              <>
                No tabs matching that search
                <br />
                🤔
              </>
            ) : (
              'This folder is empty.'
            )}
          </div>
        )}
      </div>
    </div>
  )
}
