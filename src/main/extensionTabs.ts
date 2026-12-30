import type { Session, WebContents } from 'electron'
import type { Patch } from 'immer'
import type { Requests } from '../shared/bridge'
import { resetActionTab } from './extensionButtons'
import { revokeCapture } from './extensionCapture'
import { autoDiscardable } from './extensionRetention'
import { discardedDetails, discardedTime, deferTabRemoval } from './discardedPage'
import { backgroundFrozen } from './backgroundCPU'
import { applyZoomMode, committedZoom } from './extensionZoom'
import { zoomSettings } from '../shared/extensionZoom'
import { guestPreferences } from './guestInfo'
import { descendants, findPage, tabById, uid } from '../shared/workspace'
import { moveLiveTabs } from './liveTabs'
import { scanGroups, dropGroupIndex, listedGroups } from './extensionGroupIndex'
import { extensionMove, type MovedRows, type MoveSequence } from '../shared/extensionMove'
import { enterTabWindow, extensionHost, moveExtensionTab } from './extensionHost'
import { whenMainCommit, whenMoved, type WindowContext } from './windows'

interface LiveSplit {
  id: number
  row: string
  windowId: number
}
let nextSplitId = 1

interface Slot {
  context: WindowContext
  guest: WebContents
  ses: Session
  profileId: string
  pageId: string
  pinned: boolean
  groupId?: number
  openerTabId?: number
  split?: LiveSplit
  wasActive?: boolean
  lastAccessed: number
  index: number
  position?: { spaceId: string; index: number }
  creating: boolean
  language?: string
  detecting?: { result: Promise<string>; finish: (code?: string) => void }
}
const slots = new WeakMap<WebContents, Slot>()
const transferring = new WeakSet<WebContents>()
const live = new Map<Session, Set<Slot>>()
const observing = new WeakSet<Session>()
const enabled = new WeakSet<Session>()
const visibleSelection = new WeakMap<string[], Set<string>>()
const announced = new WeakMap<WindowContext, WeakMap<Session, string>>()

function selectedPages(context: WindowContext) {
  const ids = context.state.highlighted
  if (!ids) return
  let pages = visibleSelection.get(ids)
  if (!pages) visibleSelection.set(ids, (pages = new Set(ids)))
  return pages
}

export function extensionRows(ses: Session, context: WindowContext) {
  return [...(live.get(ses) ?? [])]
    .filter((slot) => slot.context === context && !slot.guest.isDestroyed())
    .sort((a, b) => a.index - b.index)
}

function publishHighlights(ses: Session, context: WindowContext) {
  if (!enabled.has(ses) || context.window.isDestroyed()) return
  const host = extensionHost(ses)?.ctx
  const selected = selectedPages(context)
  if (!selected || !host) return
  const tabIds: number[] = []
  for (const { guest, pageId } of extensionRows(ses, context)) {
    const highlighted = selected.has(pageId)
    const details = host.store.tabDetailsCache.get(guest.id)
    if (details) details.highlighted = highlighted
    if (highlighted) tabIds.push(guest.id)
  }
  const windowId = context.window.id
  host.store.windowDetailsCache.delete(windowId)
  const sent = announced.get(context) ?? new WeakMap<Session, string>()
  // Moving tabs, or changing the focused pane in a split, does not
  // change which tabs are highlighted. Deliver the IDs in sidebar order.
  const signature = [...tabIds].sort((a, b) => a - b).join(',')
  if ((sent.get(ses) ?? '') === signature) return
  sent.set(ses, signature)
  announced.set(context, sent)
  if (tabIds.length) host.router.broadcastEvent('tabs.onHighlighted', { windowId, tabIds })
}

export function extensionSelectionChanged(context: WindowContext, previous?: string[]) {
  const pages = context.state.highlighted
  if (!pages || (pages.length === previous?.length && pages.every((p, i) => previous[i] === p))) return
  for (const [ses, group] of live) {
    if (!enabled.has(ses)) continue
    for (const slot of group)
      if (slot.context === context) {
        publishHighlights(ses, context)
        break
      }
  }
}

// For tabs.create Chrome publishes onCreated before assigning an
// explicit opener. Links and duplicates already have one at creation.
// Identify just this new page, even when several tabs open together.
const pendingOpeners = new Set<string>()
export async function createWithOpener(create: (pageId: string) => Promise<WebContents>) {
  const pageId = uid()
  pendingOpeners.add(pageId)
  try {
    return await create(pageId)
  } finally {
    pendingOpeners.delete(pageId)
  }
}

export function pendingOpener(guest: WebContents) {
  const slot = slots.get(guest)
  return slot && pendingOpeners.has(slot.pageId)
}

// Chromium creates a native child synchronously. The sidebar learns its
// page ID over IPC and cannot supply the relationship for onCreated yet.
const openingPanes = new WeakMap<WebContents, Slot>()
export function openingPane(child: WebContents, parent: WebContents) {
  const opener = slots.get(parent)
  if (opener && opener.ses === child.session) openingPanes.set(child, opener)
}

export function tabOpenerId(guest: WebContents) {
  return slots.get(guest)?.openerTabId
}

function apply(slot: Slot, details: object & { openerTabId?: number }) {
  const { context, guest, ses, pageId, pinned, creating } = slot
  const active = creating
    ? context.state.activePageId === pageId
    : extensionHost(ses)?.ctx?.store.getActiveTabFromWindow(context.window) === guest
  // Queries, background edits and losing focus to another window do not
  // constitute an activation.
  if (active && !slot.wasActive) slot.lastAccessed = Date.now()
  slot.wasActive = active
  const highlighted = selectedPages(context)?.has(pageId) ?? active
  // The host reuses these objects after a move or close. A stale ID
  // would incorrectly point into a different window.
  if (slot.openerTabId === undefined) delete details.openerTabId
  else details.openerTabId = slot.openerTabId
  Object.assign(details, {
    active,
    selected: active,
    groupId: slot.groupId ?? -1,
    lastAccessed: slot.lastAccessed,
    splitViewId: slot.split?.id ?? -1,
    highlighted,
    pinned,
    autoDiscardable: autoDiscardable(guest),
    frozen: backgroundFrozen(guest),
  })
  discardedDetails(guest, details)
}

export function assignTabDetails(details: chrome.tabs.Tab, guest: WebContents) {
  const slot = slots.get(guest)
  if (!slot) return
  // The host normally writes the ordinal in the filtered result back
  // into the underlying tab. A query for one active tab must not move
  // that tab to index zero or change the next tabs.get response.
  Object.defineProperty(details, 'index', {
    enumerable: true,
    configurable: true,
    get: () => slot.index,
    set: () => {},
  })
  apply(slot, details)
}

function activeTabs(ses: Session) {
  if (!enabled.has(ses)) return
  const store = extensionHost(ses)?.ctx?.store
  const group = live.get(ses)
  if (!store || !group) return
  // The host updates the whole session's active flags on activation.
  // Each browser window has its own selected tab.
  for (const slot of group) {
    if (slot.guest.isDestroyed()) continue
    const details = store.tabDetailsCache.get(slot.guest.id)
    if (details) apply(slot, details)
    if (!slot.context.window.isDestroyed()) store.windowDetailsCache.delete(slot.context.window.id)
  }
}

// Cross-window grouping updates the shared sidebar first. Do not expose
// the new group under a temporary ID in a sender as its panes detach.
const leaving = new WeakMap<Session, Map<WindowContext, Set<string>>>()
export function gatheringTabs(ses: Session, pages: Map<WindowContext, Set<string>>, run: () => boolean) {
  if (leaving.has(ses)) return false
  leaving.set(ses, pages)
  try {
    return run()
  } finally {
    leaving.delete(ses)
  }
}

function order(ses: Session, context: WindowContext, moved?: Set<string>, replaying?: Set<string>) {
  const group = live.get(ses)
  if (!enabled.has(ses) || context.window.isDestroyed()) return
  const headers = scanGroups(ses, context, moved)
  const departing = leaving.get(ses)?.get(context)
  if (!group) return headers.finish()
  const visible = new Map<string, Slot>()
  // A mirrored sidebar row in another window represents different live
  // Chromium tabs. Never expose or reuse a workspace UUID as an API ID.
  const windowId = context.window.id
  const splits = new Map<string, LiveSplit>()
  for (const slot of group) {
    if (slot.context !== context || slot.guest.isDestroyed() || departing?.has(slot.pageId)) continue
    visible.set(slot.pageId, slot)
    if (slot.split?.windowId === windowId) splits.set(slot.split.row, slot.split)
  }
  const first = visible.values().next().value
  if (!first) return headers.finish()
  // Keep the full set while visit consumes the remaining rows. Links
  // can point in either direction and to a specific pane of a split.
  const byPage = new Map(visible)
  const data = context.store.data
  let index = 0
  // Include only live pages belonging to this Profile and window. Each
  // pane has a separate Chromium tab ID. Shared Favorites appear once.
  const changed: WebContents[] = []
  const splitChanges: Slot[] = []
  function setSplit(slot: Slot, row?: string) {
    let split = row ? splits.get(row) : undefined
    if (row && !split) {
      split = { row, id: nextSplitId++, windowId }
      splits.set(row, split)
    }
    if (slot.split !== split && !slot.creating) splitChanges.push(slot)
    slot.split = split
  }
  function visit(ids: string[], pinned: boolean, spaceId?: string, parent?: number) {
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      if (!visible.size) return
      const item = data.items[id]
      if (item?.kind === 'folder') visit(item.children, true, spaceId, parent ?? i)
      else if (item?.kind === 'tab')
        for (const page of item.pages) {
          const slot = visible.get(page.id)
          if (!slot) continue
          const opener =
            page.referrerPageId ??
            (item.pages.length === 1 ? tabById(data, item.referrerId)?.activePage : undefined)
          slot.openerTabId = opener && opener !== page.id ? byPage.get(opener)?.guest.id : undefined
          setSplit(slot, item.pages.length > 1 ? item.id : undefined)
          slot.index = index++
          slot.position = spaceId === undefined ? undefined : { spaceId, index: parent ?? i }
          const groupId =
            !pinned && spaceId && item.todayGroup
              ? headers.visit(item.todayGroup, spaceId, slot.guest, slot.index, page.id)
              : -1
          if (
            (pinned !== slot.pinned || ((slot.groupId ?? -1) !== groupId && !replaying?.has(page.id))) &&
            !slot.creating
          )
            changed.push(slot.guest)
          slot.groupId = groupId
          slot.pinned = pinned
          visible.delete(page.id)
        }
    }
  }
  visit(data.profiles.find((p) => p.id === first.profileId)?.favorites ?? [], true)
  for (const space of data.spaces) {
    if (!visible.size) break
    if (space.profileId !== first.profileId) continue
    visit(space.pinned, true, space.id)
    visit(space.today, false, space.id)
  }
  // Peek and Little Arc pages are independent of the sidebar.
  for (const slot of visible.values()) {
    slot.index = index++
    slot.position = undefined
    slot.openerTabId = undefined
    setSplit(slot)
    if (slot.groupId !== undefined && slot.groupId !== -1) changed.push(slot.guest)
    slot.groupId = -1
  }
  headers.finish()
  for (const guest of changed) guest.emit('tab-updated')
  if (!first.creating) sortTabs(ses)
  activeTabs(ses)
  // The host only diffs built-in fields. Notify listeners after refreshing
  // the details of every pane so queries inside onUpdated agree with it.
  const host = extensionHost(ses)?.ctx
  for (const { guest, split } of splitChanges) {
    if (guest.isDestroyed()) continue
    const details = host?.store.tabDetailsCache.get(guest.id)
    if (details)
      host?.router.broadcastEvent('tabs.onUpdated', guest.id, { splitViewId: split?.id ?? -1 }, details)
  }
}

function sortTabs(ses: Session) {
  const tabs = extensionHost(ses)?.ctx?.store.tabs
  if (!tabs || tabs.size < 2 || !enabled.has(ses)) return
  // The host iterates an insertion-ordered Set in query, getAllInWindow
  // and windows.get. Keep those responses in the same order as the UI.
  const sorted = Array.from(tabs).sort((a, b) => {
    const x = slots.get(a),
      y = slots.get(b)
    if (!x || !y) return Number(!!y) - Number(!!x)
    if (x.context !== y.context) return x.context.window.id - y.context.window.id
    return x.index - y.index
  })
  let i = 0
  for (const tab of tabs)
    if (sorted[i++] !== tab) {
      tabs.clear()
      for (const ordered of sorted) tabs.add(ordered)
      break
    }
}

// A Chrome tab index spans the whole window. Arc inserts at a row in
// one Space. Keep a split or a folder together if an index lands inside it.
export function extensionInsertion(
  context: WindowContext,
  ses: Session,
  profileId: string,
  pinned: boolean,
  index?: number,
) {
  if (index === undefined || !Number.isSafeInteger(index) || index < 0) return
  if (index === 0) return 0
  const spaces = context.store.data.spaces
  const space =
    spaces.find((s) => s.id === context.state.spaceId && s.profileId === profileId) ??
    spaces.find((s) => s.profileId === profileId)
  if (!space) return
  let row = space[pinned ? 'pinned' : 'today'].length
  for (const slot of live.get(ses) ?? []) {
    if (
      slot.context === context &&
      slot.index >= index &&
      slot.pinned === pinned &&
      slot.position?.spaceId === space.id
    )
      row = Math.min(row, slot.position.index)
  }
  return row
}

export function changeTabWindow(
  source: WindowContext,
  target: WindowContext,
  guests: WebContents[],
  index: number,
) {
  const first = slots.get(guests[0])
  if (!first || first.context !== source) return false
  const to = target.store.data.spaces.find((s) => s.id === target.state.spaceId)
  if (!to || to.profileId !== first.profileId) return false
  const rows = new Set<string>()
  const own = new Set(
    [...(live.get(first.ses) ?? [])]
      .filter((s) => s.context === source && !s.guest.isDestroyed())
      .map((s) => s.pageId),
  )
  for (const guest of guests) {
    const slot = slots.get(guest)
    if (!slot || slot.context !== source || slot.ses !== first.ses) return false
    const tab = findPage(source.store.data, slot.pageId)?.tab
    if (!tab || !tab.pages.every((page) => own.has(page.id))) return false
    rows.add(tab.id)
  }
  const position =
    index < 0 ? to.today.length : extensionInsertion(target, first.ses, first.profileId, false, index)
  return (
    position !== undefined &&
    moveLiveTabs(
      [...rows].map((id) => ({ source, id })),
      target,
      first.profileId,
      position,
    )
  )
}

export function planExtensionMove(context: WindowContext, guests: WebContents[], index: number) {
  const first = slots.get(guests[0])
  if (!first || first.context !== context) return
  const visible = extensionRows(first.ses, context)
  const pages: string[] = []
  for (const guest of guests) {
    const slot = slots.get(guest)
    if (!slot || slot.context !== context || slot.ses !== first.ses) return
    pages.push(slot.pageId)
  }
  return extensionMove(
    context.store.data,
    visible.map((slot) => slot.pageId),
    pages,
    index,
    first.profileId,
    context.state.spaceId,
  )
}

export function groupIds(ses: Session, context: WindowContext) {
  return new Map([...listedGroups(ses, context)].map((g) => [g.group.id, g.info.id]))
}

export function announceMoves(
  ses: Session,
  context: WindowContext,
  steps: MoveSequence['steps'],
  groups = groupIds(ses, context),
  attach?: (pageId: string, index: number) => void,
) {
  const host = extensionHost(ses)?.ctx
  if (!host || !steps.length || context.window.isDestroyed()) return
  const byPage = new Map(extensionRows(ses, context).map((s) => [s.pageId, s]))
  for (const { pageId, fromIndex, toIndex, group } of steps) {
    const slot = byPage.get(pageId)
    if (!slot) continue
    if (fromIndex === -1) {
      attach?.(pageId, toIndex)
      continue
    }
    const id = slot.guest.id
    // A group change arrives immediately before its move, even if a
    // later step changes that same tab again. Listeners still receive
    // only the fields allowed by their own extension's host grants.
    if (group !== undefined) {
      const groupId = group === null ? -1 : (groups.get(group) ?? slot.groupId ?? -1)
      const tab = host.store.tabDetailsCache.get(id)
      if (tab)
        host.router.broadcastEvent(
          'tabs.onUpdated',
          id,
          { groupId },
          { ...tab, groupId, index: toIndex },
        )
    }
    host.router.broadcastEvent('tabs.onMoved', id, { windowId: context.window.id, fromIndex, toIndex })
  }
}

// Native moves can arrive in batches by source, whereas Chrome reports
// them in request order. Keep the synchronous reparent phase private,
// then refresh live order once per window before notifying extensions.
export function transferExtensionTabs(
  ses: Session,
  target: WindowContext,
  incoming: Slot[],
  run: () => MoveSequence['steps'] | undefined,
  attach: (pageId: string, index: number) => void,
) {
  const groups = groupIds(ses, target)
  const sources = new Set(incoming.map((s) => s.context))
  if (incoming.some((s) => transferring.has(s.guest))) return false
  let steps
  for (const { guest } of incoming) transferring.add(guest)
  try {
    steps = run()
  } finally {
    for (const { guest } of incoming) transferring.delete(guest)
  }
  if (!steps) return false
  const replay = new Set(
    steps.filter((s) => s.fromIndex === -1 || s.group !== undefined).map((s) => s.pageId),
  )
  for (const source of sources) order(ses, source)
  order(ses, target, undefined, replay)
  announceMoves(ses, target, steps, groups, attach)
  activeTabs(ses)
  for (const source of sources) publishHighlights(ses, source)
  publishHighlights(ses, target)
  return true
}

export function extensionMembershipChanged(ctx: WindowContext, patches: Patch[], changes?: MovedRows) {
  const sequence = Array.isArray(changes) ? undefined : changes
  const moved = Array.isArray(changes) ? changes : changes?.ids
  const replaying =
    sequence &&
    new Set(sequence.steps.filter((step) => step.group !== undefined).map((step) => step.pageId))
  if (
    !patches.some(
      ({ path: [collection, , field, , property] }) =>
        (collection === 'spaces' &&
          (!field || ['profileId', 'pinned', 'today'].includes(String(field)))) ||
        (collection === 'profiles' && (!field || field === 'favorites')) ||
        (collection === 'items' &&
          (!field ||
            field === 'children' ||
            field === 'todayGroup' ||
            field === 'referrerId' ||
            (field === 'pages' && (!property || property === 'id' || property === 'referrerPageId')))),
    )
  )
    return
  // Only announce rows moved directly, never the neighbors that slide
  // one slot as a side effect. A folder or split may own several guests.
  let pages: Set<string> | undefined
  for (const [ses, group] of live) {
    if (!enabled.has(ses)) continue
    if (moved?.length && !pages) {
      const data = ctx.store.data
      pages = new Set(
        descendants(data, moved).flatMap((id) => tabById(data, id)?.pages.map((p) => p.id) ?? []),
      )
    }
    const before = new Map<Slot, number>()
    const found = new Set<WindowContext>()
    for (const slot of group)
      if (slot.context.store === ctx.store) {
        found.add(slot.context)
        if (pages?.has(slot.pageId)) before.set(slot, slot.index)
      }
    const prior = sequence && found.has(ctx) ? groupIds(ses, ctx) : undefined
    for (const context of found) order(ses, context, pages, context === ctx ? replaying : undefined)
    // Another window showing the same sidebar has its own live indices.
    // Only the calling window uses the intermediate Chrome positions.
    if (sequence && prior) announceMoves(ses, ctx, sequence.steps, prior)
    for (const [slot, fromIndex] of before) {
      if (sequence && slot.context === ctx) continue
      if (slot.index === fromIndex || slot.guest.isDestroyed() || slot.context.window.isDestroyed())
        continue
      extensionHost(ses)?.ctx?.router.broadcastEvent('tabs.onMoved', slot.guest.id, {
        windowId: slot.context.window.id,
        fromIndex,
        toIndex: slot.index,
      })
    }
  }
}

export function extensionAccessChanged(ses: Session) {
  if (!ses.extensions.getAllExtensions().length) {
    enabled.delete(ses)
    for (const slot of live.get(ses) ?? []) dropGroupIndex(ses, slot.context)
    return
  }
  if (enabled.has(ses)) return
  enabled.add(ses)
  for (const context of new Set(Array.from(live.get(ses) ?? [], (s) => s.context))) order(ses, context)
}

export function registerExtensionTab(
  context: WindowContext,
  guest: WebContents,
  pageId: string,
  profileId: string,
  add: () => void,
) {
  const ses = guest.session
  const store = extensionHost(ses)?.ctx?.store
  if (!store) return add()
  if (!observing.has(ses)) {
    observing.add(ses)
    store.on('active-tab-changed', () => queueMicrotask(() => activeTabs(ses)))
    extensionAccessChanged(ses)
  }
  const group = live.get(ses) ?? new Set<Slot>()
  const slot: Slot = {
    context,
    guest,
    ses,
    profileId,
    pageId,
    index: 0,
    pinned: false,
    creating: true,
    lastAccessed: discardedTime(guest) ?? Date.now(),
  }
  group.add(slot)
  live.set(ses, group)
  slots.set(guest, slot)
  order(ses, context)
  const opener = openingPanes.get(guest)
  if (opener) {
    openingPanes.delete(guest)
    if (opener.context === context && !opener.guest.isDestroyed()) slot.openerTabId = opener.guest.id
  }
  // Registering a WebContents and selecting it are separate operations.
  // Prevent the host's default add path from selecting a background page.
  // The real active change arrives with the initial guest configuration.
  enterTabWindow(ses, context.window)
  const previous = store.getActiveTabFromWindow(context.window)
  store.windowToActiveTab.set(context.window, guest)
  try {
    add()
  } finally {
    if (previous) store.windowToActiveTab.set(context.window, previous)
    else store.windowToActiveTab.delete(context.window)
    slot.creating = false
  }
  sortTabs(ses)
  publishHighlights(ses, context)
  whenMoved(guest, (next) => {
    const old = slot.context
    slot.context = next
    if (transferring.has(guest)) return moveExtensionTab(guest, next.window)
    moveExtensionTab(guest, next.window, () => {
      order(ses, old)
      order(ses, next)
      publishHighlights(ses, old)
      publishHighlights(ses, next)
    })
  })
  whenMainCommit(guest, () => {
    resetActionTab(ses, guest.id)
    committedZoom(guest)
    slot.detecting?.finish()
    delete slot.language
  })
  guest.once('destroyed', () => {
    slot.detecting?.finish()
    group.delete(slot)
    slots.delete(guest)
    if (!group.size) live.delete(ses)
    const refresh = () => {
      order(ses, slot.context)
      publishHighlights(ses, slot.context)
    }
    if (!deferTabRemoval(guest, refresh)) refresh()
  })
}

// The page preload identifies the original document once, before any
// translation. Share its result for concurrent calls during page load.
// A blocked or unsupported document never reports a language.
export function detectTabLanguage(guest: WebContents) {
  const slot = slots.get(guest)
  if (!slot) throw Error('Tab is no longer available.')
  if (slot.language) return slot.language
  if (slot.detecting) return slot.detecting.result
  let finish: (code?: string) => void
  const result = new Promise<string>((resolve) => {
    const timeout = setTimeout(() => finish(), 5000)
    finish = (code) => {
      clearTimeout(timeout)
      delete slot.detecting
      resolve(code || 'und')
    }
  })
  slot.detecting = { result, finish: finish! }
  return result
}

export function configureExtensionTab(guest: WebContents, settings: Requests['guestInfo'][0]) {
  const slot = slots.get(guest)
  if (!slot) return
  const host = extensionHost(slot.ses)?.ctx
  if (!host) return
  const { store } = host
  applyZoomMode(guest, settings)
  const { pinned, active, zoom } = settings
  if (!active || !settings.visible) revokeCapture(guest)
  const prior = guestPreferences.get(guest.id)
  if (settings.language && prior?.language?.document !== settings.language.document) {
    slot.language = settings.language.code || 'und'
    slot.detecting?.finish(slot.language)
  }
  if (prior && prior.zoom !== zoom)
    host.router.broadcastEvent('tabs.onZoomChange', {
      tabId: guest.id,
      oldZoomFactor: prior.zoom,
      newZoomFactor: zoom,
      zoomSettings: zoomSettings(settings.defaultZoom, settings.tabZoom),
    })
  if (!active && store.getActiveTabFromWindow(slot.context.window) === guest)
    store.windowToActiveTab.delete(slot.context.window)
  const details = store.tabDetailsCache.get(guest.id)
  const changed = details?.pinned !== pinned
  const wasMuted = (details?.mutedInfo as { muted?: boolean } | undefined)?.muted
  slot.pinned = pinned
  if (changed) guest.emit('tab-updated')
  const latest = store.tabDetailsCache.get(guest.id)
  if (latest) {
    apply(slot, latest)
    if (wasMuted !== undefined && wasMuted !== guest.audioMuted) {
      const mutedInfo = { muted: guest.audioMuted }
      latest.mutedInfo = mutedInfo
      extensionHost(slot.ses)?.ctx?.router.broadcastEvent(
        'tabs.onUpdated',
        guest.id,
        { mutedInfo },
        latest,
      )
    }
  }
}
