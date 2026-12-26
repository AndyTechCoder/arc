import { maxEnabled } from '../../shared/max'
import { groupColors } from '../../shared/groupColors'
import { setGroupFolded } from '../../shared/folderListing'
import { ChevronRight, EyeOff, FolderPlus, X } from 'lucide-react'
import { type MouseEvent } from 'react'
import type { ID, Space, TodayGroup, Workspace } from '../../shared/types'
import {
  arrangeToday,
  groupMembers,
  pinGroup,
  removeHeader,
  tidyMinimum,
} from '../../shared/todayGroups'
import { tabById, titleOf } from '../../shared/workspace'
import { clearToday, closeTabs, revealItem } from '../browser/navigation'
import { execute } from '../browser/actions'
import { get, organize, request, update, useUI, toast, notifyError } from '../store'
import { IconButton } from '../common/Controls'
import { SystemSymbol } from '../common/SystemSymbol'
import './today.css'

function snapshot(data: Workspace, space: Space) {
  return JSON.stringify(space.today.map((id) => [id, tabById(data, id)?.todayGroup?.id]))
}

// Only hold detailed page values while a request is pending. Replacing
// a page in place must also invalidate a plan based on the previous title.
function contents(data: Workspace, space: Space) {
  return JSON.stringify(
    space.today.map((id) => {
      const tab = tabById(data, id)
      return tab && [tab.activePage, titleOf(tab), tab.pages.map((p) => p.url), tab.todayGroup?.title]
    }),
  )
}

async function tidy(id: ID) {
  const start = get()
  const original = start.data.spaces.find((s) => s.id === id)
  const previous = start.tidyToday?.[id]
  if (
    !original ||
    original.today.length < tidyMinimum ||
    !maxEnabled(start, 'tidyTabs') ||
    (previous && previous.phase !== 'done')
  )
    return
  const key = snapshot(start.data, original)
  if (previous?.key === key) return
  const initial = contents(start.data, original)
  update((s) => {
    s.tidyToday ??= {}
    s.tidyToday[id] = { key, phase: 'working' }
  })
  const [plan] = await Promise.all([
    request('suggestTopics', id).catch((error) => {
      notifyError(error)
      return null
    }),
    new Promise<void>((resolve) => setTimeout(resolve, 500)),
  ])
  let changed = false
  organize('Tidy Tabs', (s) => {
    changed = false
    const space = s.data.spaces.find((x) => x.id === id)
    if (!s.tidyToday?.[id]) return
    if (
      !space ||
      !plan ||
      !maxEnabled(s, 'tidyTabs') ||
      snapshot(s.data, space) !== key ||
      contents(s.data, space) !== initial
    ) {
      delete s.tidyToday[id]
      return
    }
    changed = arrangeToday(s.data, space, plan)
    s.tidyToday[id] = { key: snapshot(s.data, space), phase: 'settling' }
  })
  if (changed && get().spaceId === id) toast('Today tabs organized', 'Undo', 'undo')
  setTimeout(
    () =>
      update((s) => {
        if (s.tidyToday?.[id]?.phase === 'settling') s.tidyToday[id].phase = 'done'
      }),
    400,
  )
}

// One period, four cubic arcs with the slope of a sine at the zero crossings.
const quarter = 12.75 / 4
const dy = Math.PI / 2
const path =
  'M0 0 ' +
  Array.from({ length: 48 * 4 }, (_, i) => {
    const x = quarter * i
    const y = [0, 3, 0, -3, 0],
      s = [dy, 0, -dy, 0, dy],
      n = i % 4
    return (
      'C' +
      [
        x + quarter / 3,
        y[n] + s[n],
        x + (quarter * 2) / 3,
        y[n + 1] - s[n + 1],
        x + quarter,
        y[n + 1],
      ].join(' ')
    )
  }).join(' ')

export function TodayDivider({ space }: { space: Space }) {
  const s = useUI()
  const incognito = s.options.mode === 'incognito'
  const state = s.tidyToday?.[space.id]
  const busy = state && state.phase !== 'done'
  const offer =
    maxEnabled(s, 'tidyTabs') &&
    s.options.mode === 'browser' &&
    (busy || (space.today.length >= tidyMinimum && (!state || state.key !== snapshot(s.data, space))))
  const motion =
    busy && s.data.settings.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches
  return (
    <div
      className={
        'rule' +
        (incognito ? ' private-heading' : '') +
        (offer ? ' with-tidy' : '') +
        (busy ? ' busy' : '') +
        (motion ? ' tidy-animating' : '')
      }
      data-phase={state?.phase}
    >
      {incognito ? (
        <span className="private-badge" data-tip="Tabs in this window are private">
          <SystemSymbol name="incognitoBadge">
            <EyeOff size={15} strokeWidth={1.6} aria-hidden />
          </SystemSymbol>
          Incognito
        </span>
      ) : motion ? (
        <svg className="tidy-wave" height="10" aria-hidden>
          <g transform="translate(0 5)">
            <g className="tidy-fade">
              <g className="tidy-grow">
                <path
                  d={path}
                  vectorEffect="non-scaling-stroke"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="1"
                />
              </g>
            </g>
          </g>
        </svg>
      ) : (
        <i />
      )}
      {offer && (
        <>
          <IconButton
            label="Organize Today Tabs"
            className="tidy-button"
            disabled={!!busy}
            onClick={() => void tidy(space.id)}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
              <path d="M10 1.25 7.7 6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
              <path
                fill="currentColor"
                d="M6.45 5.4c.32-.14 2.94 1.08 3.1 1.48l.15 1-4.14-2zM5 6.6 9.65 8.8c-.12 1.87-.54 3.25-1.26 4.16a12.2 12.2 0 0 1-2.58-.86l1-2.28-1.65 2a14 14 0 0 1-1.74-.97l1.44-1.86-2.02 1.46-1.13-.93C2.75 9 4.07 7.98 5 6.6Z"
              />
            </svg>
            Tidy
          </IconButton>
          <span className="tidy-divider" />
        </>
      )}
      {(!incognito || space.today.length > 0) && <ClearTodayButton space={space} arrow={false} />}
    </div>
  )
}

export function ClearTodayButton({
  space,
  card = false,
  arrow = true,
}: {
  space: Space
  card?: boolean
  arrow?: boolean
}) {
  const selected = useUI((s) => s.multi.length > 0)
  return (
    <IconButton
      onClick={() => (card ? void clearToday(space.id, true) : execute('clearToday'))}
      label={card || selected ? 'Clear unselected Today tabs' : 'Clear Today tabs'}
      aria-label={card ? 'Clear unpinned tabs in ' + space.name : 'Clear Unpinned Tabs'}
      action={card ? undefined : 'clearToday'}
      className="clear-button"
    >
      {arrow && (
        <SystemSymbol name="clearToday">
          <svg
            width="9"
            height="11"
            viewBox="0 0 9 11"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M4.5 1v9M1 6.5l3.5 3.5L8 6.5" />
          </svg>
        </SystemSymbol>
      )}
      Clear
    </IconButton>
  )
}

export function GroupHeading({ first, group, spaceId }: { first: ID; group: TodayGroup; spaceId: ID }) {
  const folded = useUI((s) => s.layout.foldedGroups?.[group.id] === true)
  function toggle() {
    update((s) => {
      if (tabById(s.data, first)?.todayGroup?.id !== group.id) return
      setGroupFolded(s.layout, group.id, !folded)
    })
  }
  function folder() {
    organize('Create Folder', (s) => {
      const space = s.data.spaces.find((x) => x.id === spaceId)
      if (!space || tabById(s.data, first)?.todayGroup?.id !== group.id) return
      const id = pinGroup(s.data, space, first)
      if (id) {
        revealItem(s, id, spaceId)
        s.layout.folders[id] = true
        s.sidebarReveal = { spaceId, id }
      }
    })
  }
  function close() {
    const s = get()
    const space = s.data.spaces.find((x) => x.id === spaceId)
    if (space && s.spaceId === spaceId && tabById(s.data, first)?.todayGroup?.id === group.id)
      void closeTabs(groupMembers(s.data, space, first))
  }
  async function context(event: MouseEvent) {
    event.stopPropagation()
    event.preventDefault()
    const choice = await request('menu', { items: [{ id: 'remove', label: 'Remove header' }] })
    if (choice === 'remove')
      organize('Remove Header', (s) => {
        const space = s.data.spaces.find((x) => x.id === spaceId)
        if (space && tabById(s.data, first)?.todayGroup?.id === group.id)
          removeHeader(s.data, space, first)
      })
  }
  return (
    <div className="today-group" onContextMenu={context} data-first={first}>
      <span className="truncate" role="heading" aria-level={3}>
        {group.color && (
          <i
            aria-hidden
            className="group-swatch"
            style={{ backgroundColor: groupColors[group.color] }}
          />
        )}
        <button className="truncate" aria-expanded={!folded} onClick={toggle}>
          {folded && <ChevronRight size={12} strokeWidth={2.25} aria-hidden />}
          {group.title}
        </button>
      </span>
      <IconButton label="Create Folder" onClick={folder}>
        <FolderPlus size={16} />
      </IconButton>
      <IconButton label="Close tab group" onClick={close}>
        <X size={14} strokeWidth={2.3} />
      </IconButton>
    </div>
  )
}
