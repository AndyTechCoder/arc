import type {
  ArchiveEntry,
  Axis,
  Bookmark,
  Folder,
  ID,
  Mode,
  Page,
  PaneLabel,
  Position,
  Preferences,
  Profile,
  SidebarItem,
  Space,
  Tab,
  Theme,
  Workspace,
} from './types'
import { current as snapshot, isDraft, original } from 'immer'
import { forgetVisit, lastActive, recordVisit, validateTabTimes } from './tabTimes'
import { editArchive, readArchive } from './archivePatches'
import { detachPull, dismissPull, restorePull } from './pullPins'
import { maxDefaults } from './max'
import { pageLabel } from './tabTitles'
import { defaultAvatar } from './profileAvatar'
import { groupColor } from './groupColors'
import { siteSearches } from './search'
import { insertionWeights, normalise } from './splitLayout'
import { THEMES, cloneTheme, incognitoBase, usableTheme } from './themes'
import { displayURL, internalURL, documentURL, webURL } from './urls'

export const uid = () => crypto.randomUUID() as ID
export const MAX_FAVORITES = 12
export const MAX_PANES = 4
export const DEFAULT_WIDTH = 228
export const MAX_ARCHIVE = 10_000
export const HOUR = 3_600_000

export function newProfile(name = 'Default'): Profile {
  return {
    id: uid(),
    name,
    icon: '🙂',
    avatarIndex: defaultAvatar,
    favorites: [],
    archiveHours: 12,
    engine: 'Google',
    sites: {},
    searches: siteSearches(),
  }
}

export function newSpace(name: string, profileId: ID, theme: Theme = THEMES.Lilac, icon = ''): Space {
  return {
    id: uid(),
    name,
    icon,
    profileId,
    theme: cloneTheme(theme),
    pinned: [],
    today: [],
    collapsed: false,
    activeId: null,
  }
}

export function pageFor(url: string, title = '', favicon?: string): Page {
  return { id: uid(), url, title: title || displayURL(url), favicon }
}

export function tabFor(page: Page, now = Date.now()): Tab {
  return {
    id: uid(),
    kind: 'tab',
    pages: [page],
    activePage: page.id,
    axis: 'horizontal',
    weights: [1],
    lastActive: now,
  }
}

export function newFolder(name: string): Folder {
  return { id: uid(), kind: 'folder', name, children: [], open: true }
}

export function defaults(): Preferences {
  return {
    sidebarWidth: DEFAULT_WIDTH,
    sidebarHidden: false,
    toolbar: false,
    fullURL: false,
    sharedQuotes: true,
    translateTarget: '',
    translateNeverHosts: [],
    appearance: 'auto',
    peek: true,
    shiftPeek: true,
    littleArc: true,
    littleArchiveHours: 6,
    routes: [{ id: uid(), match: 'contains', pattern: 'meet.google.com', target: 'current' }],
    pictureInPicture: true,
    pictureOnAppSwitch: false,
    blockAds: true,
    blockTrackers: true,
    blockCookieBanners: false,
    boosts: true,
    animations: true,
    sounds: true,
    suggest: false,
    maxAutoOptIn: false,
    ...maxDefaults(),
    includeFavorites: true,
    ninthItem: false,
    captureGesture: true,
    saveCaptureToLibrary: false,
    offerGitHubFolder: true,
    offerPasteAndGo: false,
    shortcuts: {},
    askDownload: false,
    restoreTabs: true,
    captureHintSeen: false,
    portrait: { mode: 'site', value: 0.1, watermark: true },
    globalLittle: false,
    optionLittle: true,
    autoCheckUpdates: false,
    warnBeforeQuit: false,
    warnBeforeProfileMove: true,
    folderPreview: true,
    recentPreview: true,
    themePresetPage: 0,
    gmailPreview: false,
    googleCalendarPreview: false,
    notionCalendarPreview: false,
    outlookCalendarPreview: false,
    outlookMailPreview: false,
    haptics: true,
    shareTheme: false,
    dragFromTop: false,
    accountName: 'Account',
    icon: 0,
    priorities: {},
    devLocalhost: true,
    spellcheck: true,
    clipboardConfirmations: true,
    performanceAlerts: false,
    freezeBackgroundTabs: true,
    inactiveTabAppearance: false,
    sleepMinutes: 30,
    energySaver: true,
    saveWhenUnplugged: false,
  }
}

export function createWorkspace(mode: Mode = 'browser'): Workspace {
  const privateMode = mode === 'incognito'
  const profile = newProfile(privateMode ? 'Incognito' : 'Default')
  const first = newSpace(
    privateMode ? 'Incognito' : 'Personal',
    profile.id,
    privateMode
      ? {
          ...THEMES.Graphite,
          colors: [incognitoBase],
          material: 'dark',
          vibrant: false,
          appearance: 'dark',
        }
      : THEMES.Lilac,
    privateMode ? '🕶️' : '🤠',
  )
  const data: Workspace = {
    schema: 1,
    lastSpaceId: first.id,
    profiles: [profile],
    spaces: [first],
    items: {},
    archive: [],
    settings: defaults(),
    docs: {},
    boosts: [],
    media: [],
    onboarded: mode !== 'browser',
  }
  if (mode === 'browser') {
    data.spaces.push(newSpace('Work', profile.id, THEMES.Sky, '🚀'))
    const welcome = openTab(
      data,
      'arc://welcome',
      { spaceId: first.id, zone: 'pinned' },
      'Getting Started',
    )
    const basics = newFolder('Arc Basics')
    basics.open = false
    data.items[basics.id] = basics
    first.pinned.push(basics.id)
    for (const [url, title] of [
      ['arc://basics', 'Learn Arc in Minutes'],
      ['arc://shortcuts', 'Essential Shortcuts'],
    ]) {
      // These two pages arrive together. A clock tick during setup must
      // not reverse the folder preview before either page is visited.
      const tab = openTab(
        data,
        url,
        { spaceId: first.id, zone: 'pinned', folderId: basics.id },
        title,
        false,
      )
      tab.lastActive = welcome.lastActive
    }
    first.activeId = welcome.id
  }
  return data
}

export function spaceById(data: Workspace, id: ID) {
  return data.spaces.find((s) => s.id === id) ?? data.spaces[0]
}

export function renameSpace(data: Workspace, id: ID, text: string) {
  const index = data.spaces.findIndex((s) => s.id === id)
  const space = data.spaces[index]
  if (!space) return
  const name = text.trim()
  if (name) delete space.automaticName
  else space.automaticName = true
  space.name = name || 'Space ' + (index + 1)
}

// Only generated labels follow the current order. Replace the row instead
// of mutating the source workspace when appending an imported sidebar.
export function numberUnnamedSpaces(spaces: Space[]) {
  for (const [i, space] of spaces.entries()) {
    if (!space.automaticName) continue
    const name = 'Space ' + (i + 1)
    if (space.name !== name) spaces[i] = { ...space, name }
  }
}

export function optionalSpaceHeader(data: Workspace, space: Space) {
  return data.spaces.length === 1 && space.automaticName === true && !space.icon
}

export function hiddenSpaceHeader(data: Workspace, space: Space) {
  return optionalSpaceHeader(data, space) && !data.settings.showSingleSpaceHeader
}

// A collapsed state can arrive from an imported layout or another window.
// With no disclosure button every pin must still be reachable.
export function pinsCollapsed(
  data: Workspace,
  space: Space,
  layout?: { collapsed?: Record<ID, boolean> },
) {
  return !hiddenSpaceHeader(data, space) && (layout?.collapsed?.[space.id] ?? space.collapsed)
}

export function profileFor(data: Workspace, space: Space, options?: { mode: Mode; profileId?: ID }) {
  // A Little Arc owns its Profile even if its original Space is reassigned.
  const independent = options?.mode === 'little' && data.profiles.find((p) => p.id === options.profileId)
  return independent || data.profiles.find((p) => p.id === space.profileId) || data.profiles[0]
}

export function littleSpace(data: Workspace, last: ID, profileId?: ID) {
  const recent = spaceById(data, last)
  if (!profileId || recent.profileId === profileId) return recent
  return data.spaces.find((s) => s.profileId === profileId) ?? recent
}

export function tabById(data: Workspace, id?: ID | null) {
  const item = id && data.items[id]
  return item && item.kind === 'tab' ? item : undefined
}

export function activePage(tab: Tab): Page {
  return tab.pages.find((p) => p.id === tab.activePage) ?? tab.pages[0]
}

// Apple Events name a tab through a specific Space and window. A split
// Favorite can be selected in several of them, each on a different pane.
// Never resolve a stale selection to a page outside the requested tab.
export function pageInSpace(
  tab: Tab,
  space: Space,
  window: { selected?: Record<ID, ID | null>; selectedPanes?: Record<ID, ID> },
) {
  const local = window.selected?.[space.id]
  if (tab.pages.length > 1 && (local === undefined ? space.activeId : local) === tab.id) {
    const pane = window.selectedPanes?.[space.id]
    const remembered = pane && tab.pages.find((p) => p.id === pane)
    if (remembered) return remembered
  }
  return activePage(tab)
}

export function titleOf(item: SidebarItem) {
  return item.kind === 'folder'
    ? item.name
    : item.name ||
        (item.icon && item.pages.length > 1
          ? item.pages.length + ' Tabs'
          : item.pages.map(pageLabel).join('  /  '))
}

export function bookmark(page: Page): Bookmark {
  return { url: page.url, title: page.title, favicon: page.favicon }
}

// A position describes an insertion gap in the list BEFORE a move. This keeps
// pointer drops, keyboard commands and multi-select moves consistent.
export function listAt(data: Workspace, pos: Position): ID[] | undefined {
  const space = data.spaces.find((s) => s.id === pos.spaceId)
  if (!space) return
  if (pos.folderId) {
    const folder = data.items[pos.folderId]
    return folder?.kind === 'folder' && pos.zone === 'pinned' ? folder.children : undefined
  }
  return pos.zone === 'favorites' ? profileFor(data, space).favorites : space[pos.zone]
}

// An empty folder has no tab to reset. Closed folders and Favorites
// still participate, even in a Space whose only visible rows are Today.
export function hasPinnedTabs(data: Workspace, space: Space) {
  const hasTab = (id: ID): boolean => {
    const item = data.items[id]
    return item?.kind === 'tab' || (item?.kind === 'folder' && item.children.some(hasTab))
  }
  return profileFor(data, space).favorites.some(hasTab) || space.pinned.some(hasTab)
}

type Expansion = import('./folderListing').FolderLayout

export function descendants(data: Workspace, ids: ID[], visibleOnly = false, layout?: Expansion): ID[] {
  const result: ID[] = []
  for (const id of ids) {
    const item = data.items[id]
    if (!item) continue
    result.push(id)
    if (item.kind === 'folder' && ((layout?.folders[id] ?? item.open) || !visibleOnly)) {
      result.push(...descendants(data, item.children, visibleOnly, layout))
    } else if (item.kind === 'folder' && layout?.peeked?.[id]) {
      result.push(...layout.peeked[id])
    }
  }
  return result
}

export function tabsIn(
  data: Workspace,
  space: Space,
  visibleOnly = false,
  includeFavorites = true,
  layout?: Expansion,
) {
  const ids = [
    ...(includeFavorites ? profileFor(data, space).favorites : []),
    ...(visibleOnly && pinsCollapsed(data, space, layout)
      ? []
      : descendants(data, space.pinned, visibleOnly, layout)),
    ...space.today,
  ]
  return ids.filter((id) => data.items[id]?.kind === 'tab')
}

// Looking up one tab must not create drafts for every item in its Space.
// Read the current arrays, including any inserts made earlier in this edit.
function readIds(ids: ID[]) {
  return isDraft(ids) ? snapshot(ids) : ids
}

export function tabInSpace(data: Workspace, space: Space, id: ID) {
  if (!tabById(data, id)) return false
  if (
    readIds(space.pinned).includes(id) ||
    readIds(space.today).includes(id) ||
    readIds(profileFor(data, space).favorites).includes(id)
  )
    return true
  const items = isDraft(data.items) ? snapshot(data.items) : data.items
  function inside(ids: ID[]): boolean {
    for (const key of ids) {
      const row = items[key]
      if (row?.kind === 'folder' && (row.children.includes(id) || inside(row.children))) return true
    }
    return false
  }
  return inside(readIds(space.pinned))
}

export function locate(
  data: Workspace,
  id: ID,
  preferredSpace = data.lastSpaceId,
): Position | undefined {
  const search = (ids: ID[], pos: Position): Position | undefined => {
    const rows = readIds(ids)
    const index = rows.indexOf(id)
    if (index !== -1) {
      const groupId = pos.zone === 'today' && tabById(data, id)?.todayGroup?.id
      return groupId ? { ...pos, index, groupId } : { ...pos, index }
    }
    if (pos.zone !== 'pinned') return
    for (const child of rows) {
      const item = data.items[child]
      if (item?.kind === 'folder') {
        const found = search(item.children, { ...pos, folderId: child })
        if (found) return found
      }
    }
    return undefined
  }
  const first = spaceById(data, preferredSpace)
  for (const space of [first, ...data.spaces.filter((s) => s.id !== first.id)]) {
    for (const zone of ['favorites', 'today', 'pinned'] as const) {
      const pos = { spaceId: space.id, zone }
      const found = search(listAt(data, pos)!, pos)
      if (found) return found
    }
  }
  return undefined
}

// Guest events carry a page ID. The owning tab can change in a split,
// a move, or a restore. Cache IDs only on immutable item maps and check
// the draft itself before returning a row that can be edited.
const owners = new WeakMap<Workspace['items'], Map<ID, ID>>()
// A title update, activation or favicon changes the item map for every
// running guest. Keep the last known IDs as hints across such revisions,
// always verifying the actual page in the current revision (or draft).
const recentOwners = new WeakMap<Workspace['profiles'], Map<ID, ID>>()
export function findPage(data: Workspace, id: ID) {
  const items = data.items
  const editing = isDraft(items)
  const base = editing ? original(items)! : items
  let index = owners.get(base)
  if (!index) {
    // Checking that a large item map is frozen can visit every key.
    // Try the previous owner first. We validate both IDs against this
    // revision, so even a mutable draft can take this path safely.
    const profiles = isDraft(data.profiles) ? original(data.profiles)! : data.profiles
    const hint = recentOwners.get(profiles)?.get(id)
    const previous = hint && tabById(data, hint)
    if (previous) {
      const page = previous.pages.find((p) => p.id === id)
      if (page) return { tab: previous, page }
    }
    if (Object.isFrozen(base)) {
      index = new Map()
      for (const tab of Object.values(base)) {
        if (tab.kind === 'tab') for (const page of tab.pages) index.set(page.id, tab.id)
      }
      owners.set(base, index)
      recentOwners.set(profiles, index)
    }
  }
  if (index) {
    const tab = tabById(data, index.get(id))
    const page = tab?.pages.find((p) => p.id === id)
    if (tab && page) return { tab, page }
    if (!editing) return undefined
  }
  // New or moved pages may not be in the original map. Avoid asking
  // Immer for every item's proxy before even checking the first one.
  for (const key in items) {
    const tab = tabById(data, key)
    const page = tab?.pages.find((p) => p.id === id)
    if (tab && page) return { tab, page }
  }
  return undefined
}

// The page, unlike its current sidebar row, survives joining or leaving a
// split. A missing page must not turn a different pane into the opener.
export function referrerRow(data: Workspace, tab: Tab) {
  const pageId = tab.pages.length === 1 && tab.pages[0].referrerPageId
  if (!pageId) return tab.referrerId
  if (tabById(data, tab.referrerId)?.pages.some((p) => p.id === pageId)) return tab.referrerId
  return findPage(data, pageId)?.tab.id
}

export function linkFrom(tab: Tab | undefined, parent: Tab) {
  if (!tab || tab.id === parent.id) return false
  const pageId = tab.pages.length === 1 && tab.pages[0].referrerPageId
  return pageId ? parent.pages.some((p) => p.id === pageId) : tab.referrerId === parent.id
}

// Upgrade a row-only reference before it could be inherited by a
// different child. Previously saved splits have no per-pane reference.
export function retainPaneOpener(data: Workspace, tab: Tab) {
  if (tab.pages.length !== 1 || !tab.referrerId) return
  const parent = tabById(data, tab.referrerId)
  if (parent && parent.id !== tab.id) tab.pages[0].referrerPageId ??= parent.activePage
  delete tab.referrerId
}

// Successive links grow a contiguous run below their opener in click order.
// A link can open links of its own. A pin starts its run at the head of
// Today, and starts a new one when an unrelated tab takes that spot.
export function nextLinkIndex(data: Workspace, space: Space, opener: ID) {
  const family = new Set([opener])
  const list = space.today
  const group = tabById(data, opener)?.todayGroup?.id
  let index = list.indexOf(opener) + 1
  while (index < list.length) {
    const id = list[index]
    const next = tabById(data, id)
    const source = next && referrerRow(data, next)
    if (!source || !family.has(source) || next.todayGroup?.id !== group) break
    family.add(id)
    index++
  }
  return index
}

// Only a single Today page can return across tabs. A pin keeps its
// referrer in case it is unpinned, but only traverses its own history.
export function backToReferrer(data: Workspace, pageId: ID, spaceId: ID) {
  const source = findPage(data, pageId)?.tab
  const space = data.spaces.find((s) => s.id === spaceId)
  if (
    !space ||
    !source ||
    (!source.referrerId && !source.pages[0]?.referrerPageId) ||
    source.pages.length !== 1 ||
    !space.today.includes(source.id)
  )
    return
  const parent = tabById(data, referrerRow(data, source))
  if (!parent || parent.id === source.id || locate(data, parent.id, spaceId)?.spaceId !== spaceId) return
  return parent
}

// A header belongs to a contiguous run of Today rows. A drop between two
// members stays in the run. At a boundary, the hovered row decides.
function groupAt(data: Workspace, list: ID[], index: number, preferred?: ID) {
  const left = tabById(data, list[index - 1])?.todayGroup
  const right = tabById(data, list[index])?.todayGroup
  if (left && (left.id === right?.id || left.id === preferred)) return { ...left }
  if (right && right.id === preferred) return { ...right }
  return undefined
}

function setZone(tab: Tab, pinned: boolean) {
  if (pinned) delete tab.todayGroup
  for (const p of tab.pages) {
    if (pinned) p.home ??= bookmark(p)
    else delete p.home
  }
}

// Use only at the start of a window selection transaction, before that
// transaction has made any other tab or tree edits. Reading the committed
// tab avoids asking Immer to clone every item in a large Space.
export function activateTab(data: Workspace, id: ID, spaceId: ID, pageId?: ID, now = Date.now()) {
  const base = isDraft(data) ? original(data)! : data
  const space = base.spaces.find((s) => s.id === spaceId)
  const tab = tabById(base, id)
  if (!space || !tab || !tabInSpace(base, space, id)) return
  if (
    space.pinned.length + space.today.length >= 512 &&
    !(id in Object.prototype) &&
    !tab.sleeping &&
    !tab.unread &&
    (!pageId || pageId === tab.activePage)
  ) {
    recordVisit(data, id, now)
    spaceById(data, spaceId).activeId = id
    data.lastSpaceId = spaceId
  } else selectTab(data, id, spaceId, pageId, now)
  return tab
}

export function selectTab(data: Workspace, id: ID, spaceId: ID, pageId?: ID, now = Date.now()) {
  const tab = tabById(data, id)
  const space = spaceById(data, spaceId)
  if (!tab || !tabInSpace(data, space, id)) return
  forgetVisit(data, id)
  tab.lastActive = now
  if (tab.unread) delete tab.unread
  if (tab.sleeping) delete tab.sleeping
  if (pageId && tab.pages.some((p) => p.id === pageId)) tab.activePage = pageId
  space.activeId = id
  data.lastSpaceId = space.id
}

function insert(data: Workspace, item: SidebarItem, pos: Position) {
  const list = listAt(data, pos)
  if (!list || (pos.zone === 'favorites' && list.length >= MAX_FAVORITES)) return false
  if (item.kind === 'folder' && pos.zone !== 'pinned') return false
  data.items[item.id] = item
  const index = pos.index ?? (pos.zone === 'today' ? 0 : list.length)
  if (item.kind === 'tab') {
    setZone(item, pos.zone !== 'today')
    if (pos.zone === 'today') {
      const group = groupAt(data, list, index, pos.groupId)
      if (group) item.todayGroup = group
      else if (item.todayGroup?.id !== pos.groupId) delete item.todayGroup
    }
  }
  list.splice(index, 0, item.id)
  return true
}

export function addTab(data: Workspace, page: Page, pos: Position, focus = true): Tab {
  const tab = tabFor(page)
  if (!insert(data, tab, pos)) {
    // A full favorites row must never discard an opened URL.
    insert(data, tab, { spaceId: spaceById(data, pos.spaceId).id, zone: 'today' })
  }
  if (focus) selectTab(data, tab.id, pos.spaceId)
  return tab
}

export function openTab(data: Workspace, url: string, pos: Position, title = '', focus = true) {
  return addTab(data, pageFor(url, title), pos, focus)
}

function chooseNext(data: Workspace, space: Space, excluding: ID[] = []) {
  const candidates = tabsIn(data, space)
    .map((id) => tabById(data, id)!)
    .filter((t) => !excluding.includes(t.id) && !t.sleeping)
    .sort((a, b) => lastActive(data, b) - lastActive(data, a))
  space.activeId = candidates[0]?.id ?? null
}

export function repairSelections(data: Workspace) {
  for (const s of data.spaces) {
    if (s.activeId && !tabInSpace(data, s, s.activeId)) chooseNext(data, s)
  }
}

// Range selections can contain both a folder and some of its children.
// Act on the highest selected ancestor exactly once, preserving display order.
function selectedTree(data: Workspace, selection: ID[]) {
  const all = [...new Set(selection)].filter((id) => data.items[id])
  const nested = new Set(
    all.flatMap((id) => {
      const item = data.items[id]
      return item.kind === 'folder' ? descendants(data, item.children) : []
    }),
  )
  return { ids: all.filter((id) => !nested.has(id)), nested }
}
export function selectionRoots(data: Workspace, selection: ID[]) {
  return selectedTree(data, selection).ids
}
export function selectionContents(data: Workspace, selection: ID[]) {
  return descendants(data, selectionRoots(data, selection))
}

// Cached reviews belong to the importing Profile. A folder can move
// with all its children in one step, bypassing individual tab moves.
function forgetSavedPulls(data: Workspace, children: ID[]) {
  for (const id of descendants(data, children)) {
    const item = data.items[id]
    if (item?.kind === 'tab' && (item.savedPull || item.originalPull)) detachPull(item)
  }
}

export function moveItems(data: Workspace, selection: ID[], dest: Position, reveal = true): boolean {
  const target = listAt(data, dest)
  if (!target || !selection.length) return false
  if (dest.folderId && locate(data, dest.folderId)?.spaceId !== dest.spaceId) return false
  const { ids, nested } = selectedTree(data, selection)
  if (!ids.length || (dest.folderId && (ids.includes(dest.folderId) || nested.has(dest.folderId))))
    return false
  if (dest.zone !== 'pinned' && ids.some((id) => data.items[id].kind === 'folder')) return false
  if (dest.zone === 'favorites' && new Set([...target, ...ids]).size > MAX_FAVORITES) return false
  let index = dest.index ?? (dest.zone === 'today' ? 0 : target.length)
  const group = dest.zone === 'today' && groupAt(data, target, index, dest.groupId)
  for (const id of ids) {
    const source = locate(data, id, dest.spaceId)
    if (!source) continue
    const list = listAt(data, source)!
    if (list === target && source.index! < index) index--
    list.splice(source.index!, 1)
    const item = data.items[id]
    if (item.kind === 'tab') {
      const binding = item.originalPull ?? item.savedPull
      if (
        (binding &&
          (dest.folderId !== binding.folderId ||
            binding.profileId !== spaceById(data, dest.spaceId).profileId)) ||
        (item.pull && dest.folderId !== item.pull.managedBy)
      )
        detachPull(item)
      setZone(item, dest.zone !== 'today')
      if (group) item.todayGroup = { ...group }
      else delete item.todayGroup
    } else if (spaceById(data, source.spaceId).profileId !== spaceById(data, dest.spaceId).profileId) {
      forgetSavedPulls(data, item.children)
    }
  }
  target.splice(Math.max(0, index), 0, ...ids)
  if (dest.folderId && reveal) (data.items[dest.folderId] as Folder).open = true
  if (dest.zone === 'pinned' && reveal) spaceById(data, dest.spaceId).collapsed = false
  repairSelections(data)
  return true
}

export function changeFavoriteProfile(data: Workspace, id: ID, profileId: ID) {
  const source = data.profiles.find((p) => p.favorites.includes(id))
  const target = data.profiles.find((p) => p.id === profileId)
  if (!source || !target || source === target || target.favorites.length >= MAX_FAVORITES) return false
  source.favorites.splice(source.favorites.indexOf(id), 1)
  target.favorites.push(id)
  repairSelections(data)
  return true
}

export function makeFolder(data: Workspace, pos: Position, name = 'Untitled', children: ID[] = []) {
  const folder = newFolder(name)
  if (!insert(data, folder, { ...pos, zone: 'pinned' })) return
  if (children.length)
    moveItems(data, children, { spaceId: pos.spaceId, zone: 'pinned', folderId: folder.id })
  spaceById(data, pos.spaceId).collapsed = false
  return folder.id
}

function copyPages(item: Tab) {
  const pages = item.pages.map((p) => {
    const page = { ...p, id: uid(), home: p.home ? { ...p.home } : undefined }
    delete page.referrerPageId
    return page
  })
  const activePage = pages[item.pages.findIndex((p) => p.id === item.activePage)]?.id ?? pages[0].id
  return { pages, activePage }
}

export function duplicate(data: Workspace, id: ID, dest?: Position): ID | undefined {
  const item = data.items[id]
  const source = locate(data, id)
  if (!item || !source) return
  const pos = dest ?? { ...source, index: source.index! + 1 }
  if (item.kind === 'folder') {
    const copy = { ...item, id: uid(), children: [] as ID[] }
    delete copy.github
    delete copy.pendingGitHub
    delete copy.pendingFilters
    delete copy.hiddenRepositories
    delete copy.hiddenPulls
    delete copy.filteredPulls
    if (!insert(data, copy, pos)) return
    for (const child of [...item.children])
      duplicate(data, child, { spaceId: pos.spaceId, zone: 'pinned', folderId: copy.id })
    return copy.id
  }
  const { pages } = copyPages(item)
  const active = pages[0]
  const copy = {
    ...item,
    pages,
    id: uid(),
    activePage: active.id,
    weights: [...item.weights],
    lastActive: Date.now(),
  }
  delete copy.referrerId
  delete copy.unread
  detachPull(copy)
  if (pos.zone !== 'today') copy.sleeping = true
  else delete copy.sleeping
  return insert(data, copy, pos) ? copy.id : undefined
}

export function togglePin(data: Workspace, id: ID, spaceId: ID) {
  const pos = locate(data, id, spaceId)
  if (!pos || data.items[id].kind === 'folder') return false
  return moveItems(data, [id], { spaceId, zone: pos.zone === 'today' ? 'pinned' : 'today' })
}

export function archiveLimit(data: Workspace) {
  return Number.isSafeInteger(data.archiveCapacity)
    ? Math.max(MAX_ARCHIVE, Math.min(250_000, data.archiveCapacity!))
    : MAX_ARCHIVE
}

// Menus update on focus and while typing. Large imported archives are
// immutable snapshots between edits, so a missing Profile costs one scan.
const archivedProfiles = new WeakMap<readonly { profileId: ID }[], Set<ID>>()
function hasEntries(entries: readonly { profileId: ID }[] | undefined, profileId: ID) {
  if (!entries?.length) return false
  if (entries[0].profileId === profileId) return true
  if (entries.length < 512 || !Object.isFrozen(entries))
    return entries.some((e) => e.profileId === profileId)
  let ids = archivedProfiles.get(entries)
  if (!ids) {
    ids = new Set<ID>()
    for (const entry of entries) ids.add(entry.profileId)
    archivedProfiles.set(entries, ids)
  }
  return ids.has(profileId)
}
export function hasArchive(data: Workspace, profileId: ID) {
  return hasEntries(data.archive, profileId) || hasEntries(data.archiveFolders, profileId)
}

export function archiveSize(data: Workspace) {
  return data.archive.length + (data.archiveFolders?.length ?? 0)
}

export function archiveTab(
  data: Workspace,
  tab: Tab,
  from: Position,
  reason: ArchiveEntry['reason'],
  when = Date.now(),
) {
  const profileId = spaceById(data, from.spaceId).profileId
  const archive = editArchive(data)
  if (tab.savedPull || tab.lastActive !== lastActive(data, tab)) {
    tab = { ...tab, lastActive: lastActive(data, tab) }
    delete tab.savedPull
  }
  archive.unshift({ id: uid(), when, profileId, from, tab, reason })
  const limit = archiveLimit(data)
  // Both lists are newest first. Respect the shared limit even in a
  // workspace whose oldest entry is an empty folder.
  while (archiveSize(data) > limit && data.archiveFolders?.length) {
    const oldest = archive.at(-1)
    if (!oldest || data.archiveFolders.at(-1)!.when < oldest.when) data.archiveFolders.pop()
    else archive.pop()
  }
  if (archive.length > limit) archive.length = limit
}

export function resetPage(page: Page) {
  if (!page.home) return
  Object.assign(page, page.home)
}

export function closeItem(
  data: Workspace,
  id: ID,
  spaceId: ID,
  reason: ArchiveEntry['reason'] = 'closed',
) {
  const item = data.items[id]
  const pos = locate(data, id, spaceId)
  if (!item || !pos) return
  if (item.kind === 'folder') {
    for (const child of [...item.children].reverse()) closeItem(data, child, spaceId, 'removed')
  } else if (pos.zone !== 'today' && reason === 'closed') {
    // ⌘W on a pin unloads it. Removing it is a separate, explicit action.
    item.sleeping = true
    item.pages.forEach(resetPage)
    for (const space of data.spaces) if (space.activeId === id) chooseNext(data, space, [id])
    return
  } else {
    if (reason === 'removed' && pos.folderId && (item.pull || item.originalPull)) {
      const owner = data.items[pos.folderId]
      if (owner?.kind === 'folder') dismissPull(owner, item)
    }
    // Removing a Favorite is undoable but never puts its URL in the Archive.
    if (pos.zone !== 'favorites' || reason !== 'removed') archiveTab(data, item, pos, reason)
  }
  listAt(data, pos)!.splice(pos.index!, 1)
  forgetVisit(data, id)
  delete data.items[id]
  for (const s of data.spaces) if (s.activeId === id) chooseNext(data, s)
}

function reopenedTab(saved: Tab): Tab {
  return { ...saved, weights: [...saved.weights], pages: saved.pages.map((page) => ({ ...page })) }
}

export function restoredPin(saved: Tab) {
  const tab = reopenedTab(saved)
  setZone(tab, true)
  tab.sleeping = true
  return tab
}

export function restore(
  data: Workspace,
  entryId: ID,
  target?: ID,
  source: 'reopen' | 'library' = 'reopen',
  approvedProfile?: ID,
) {
  const archive = readArchive(data)
  const entryIndex = archive.findIndex((a) => a.id === entryId)
  if (entryIndex === -1) return
  const { tab: saved, from, profileId } = archive[entryIndex]
  const requested = data.spaces.find((space) => space.id === target)
  const space =
    requested ??
    data.spaces.find((s) => s.id === from.spaceId && s.profileId === profileId) ??
    data.spaces.find((s) => s.profileId === profileId)
  if (!space) return
  const changing = space.profileId !== profileId
  if (
    changing &&
    (source !== 'library' ||
      space.profileId !== approvedProfile ||
      saved.pages.some((p) => !webURL(p.url)))
  )
    return
  const pos: Position = changing ? { spaceId: space.id, zone: 'today' } : { ...from, spaceId: space.id }
  if (pos.folderId && locate(data, pos.folderId)?.spaceId !== space.id) delete pos.folderId
  const order = archive[entryIndex].folderOrder
  if (pos.folderId && order !== undefined) {
    // When ⇧⌘T has restored just the nested folders, only siblings
    // already back in the sidebar occupy their original positions.
    let index = order
    for (const other of archive)
      if (
        other.from.folderId === pos.folderId &&
        other.folderOrder !== undefined &&
        other.folderOrder < order &&
        other.profileId === profileId
      )
        index--
    pos.index = Math.max(0, index)
  }
  if (!pos.folderId && (source === 'library' || from.spaceId !== space.id || from.folderId)) {
    delete pos.index
    delete pos.groupId
  }
  // A second restore in one transaction can select an immutable row from
  // the original array. Only the restored tab and its pages need a copy.
  let tab: Tab
  if (changing) {
    // Restore only the addresses with fresh page identities. Keep pane
    // geometry without carrying across navigation, metadata or page state.
    const active = saved.pages.findIndex((p) => p.id === saved.activePage)
    const pages = saved.pages.map((p) => pageFor(p.url))
    tab = {
      ...tabFor(pages[0]),
      pages,
      activePage: pages[Math.max(active, 0)].id,
      weights: [...saved.weights],
      axis: saved.axis,
    }
  } else tab = reopenedTab(saved)
  if (data.items[tab.id] || !insert(data, tab, pos)) return
  if (tab.pull || tab.originalPull) {
    const owner = pos.folderId && data.items[pos.folderId]
    restorePull(data, owner && owner.kind === 'folder' ? owner : undefined, tab)
  }
  if (pos.zone === 'today') {
    tab.restoredFrom = entryId
    // Library restores stay in the background. Give an old tab a full
    // archive interval even if the user doesn't open it immediately.
    if (source === 'library') tab.receivedAt = Date.now()
  }
  data.archive = archive.toSpliced(entryIndex, 1)
  if (source === 'reopen') selectTab(data, tab.id, space.id)
  return tab.id
}

export function archivePeriod(hours: number) {
  if (hours === 0) return 'Never'
  if (hours === 0.5) return '30 minutes'
  if (hours > 24 && hours % 24 === 0) return hours / 24 + ' days'
  return hours === 1 ? '1 hour' : hours + ' hours'
}

export function autoArchive(data: Workspace, now: number, protectedTabs: Set<ID>) {
  const archived: ID[] = []
  for (const space of data.spaces) {
    const { archiveHours } = profileFor(data, space)
    if (!archiveHours) continue
    // Scan backwards so removal doesn't alter the indices of subsequent entries.
    for (const id of [...space.today].reverse()) {
      const tab = tabById(data, id)
      if (
        !tab ||
        protectedTabs.has(id) ||
        space.activeId === id ||
        now - Math.max(lastActive(data, tab), tab.receivedAt ?? 0) < archiveHours * HOUR
      )
        continue
      closeItem(data, id, space.id, 'auto')
      archived.push(id)
    }
  }
  return archived
}

// Convert the two Space-owned lists in a single transaction. Favorites
// belong to a Profile and stay there. Preserve page IDs, split sizes,
// nested folders, named pins and the user's routing decisions.
export function spaceIntoFolder(data: Workspace, sourceId: ID, destinationId: ID) {
  const source = data.spaces.find((s) => s.id === sourceId)
  const destination = data.spaces.find((s) => s.id === destinationId)
  if (!source || !destination || source.id === destination.id) return
  const folder = newFolder(source.name)
  folder.children = [...source.pinned, ...source.today]
  for (const id of source.today) {
    const tab = tabById(data, id)
    if (tab) setZone(tab, true)
  }
  data.items[folder.id] = folder
  destination.pinned.push(folder.id)
  destination.collapsed = false
  if (source.activeId && descendants(data, folder.children).includes(source.activeId))
    destination.activeId = source.activeId
  if (data.lastSpaceId === sourceId) data.lastSpaceId = destinationId
  if (data.settings.defaultSpace === sourceId) data.settings.defaultSpace = destinationId
  if (data.settings.defaultLittleSpace === sourceId) data.settings.defaultLittleSpace = destinationId
  for (const route of data.settings.routes) if (route.target === sourceId) route.target = destinationId
  data.spaces.splice(data.spaces.indexOf(source), 1)
  numberUnnamedSpaces(data.spaces)
  return folder.id
}

export function sameTabPages(before: Tab, now: Tab) {
  return (
    before.pages.length === now.pages.length &&
    before.pages.every((page, i) => page.id === now.pages[i].id && page.url === now.pages[i].url)
  )
}

// Removing a Space or changing its Profile also retires live Favorite
// pages if no other Space uses that Profile. The saved tiles stay put.
function departingFavorites(data: Workspace, space: Space) {
  return data.spaces.some((s) => s.id !== space.id && s.profileId === space.profileId)
    ? []
    : profileFor(data, space).favorites
}

export function departingSpaceItems(data: Workspace, space: Space) {
  return [...space.pinned, ...space.today, ...departingFavorites(data, space)]
}

// A leave prompt can outlive a sidebar edit from another window. Check
// the whole tree again just before committing, including on conflict
// retries. Loading a favicon or changing selection need not block an edit.
export function sameSpaceContents(before: Workspace, after: Workspace, id: ID) {
  const prior = before.spaces.find((s) => s.id === id)
  const next = after.spaces.find((s) => s.id === id)
  if (!prior || !next || prior.profileId !== next.profileId || prior.name !== next.name) return false
  if (before === after) return true
  const same = (left: ID[], right: ID[]): boolean =>
    left.length === right.length &&
    left.every((child, i) => {
      if (child !== right[i]) return false
      const a = before.items[child],
        b = after.items[child]
      if (!a || !b) return false
      if (a.kind === 'folder')
        return b.kind === 'folder' && a.name === b.name && same(a.children, b.children)
      return b.kind === 'tab' && sameTabPages(a, b)
    })
  return (
    same(prior.pinned, next.pinned) &&
    same(prior.today, next.today) &&
    same(departingFavorites(before, prior), departingFavorites(after, next))
  )
}

// Follow the order the window showed before the deletion. A remote patch
// can remove several Spaces or reorder the survivors in the same edit.
export function spaceAfterRemoval(before: readonly Space[], id: ID, remaining?: readonly Space[]) {
  const index = before.findIndex((space) => space.id === id)
  const keep = remaining && new Set(remaining.map((space) => space.id))
  for (let i = index - 1; i >= 0; i--) if (!keep || keep.has(before[i].id)) return before[i].id
  for (let i = index + 1; i < before.length; i++)
    if (!keep || keep.has(before[i].id)) return before[i].id
  return (remaining ?? before)[0].id
}

export function removeSpace(data: Workspace, id: ID) {
  const space = data.spaces.find((s) => s.id === id)
  if (!space || data.spaces.length === 1) return false
  for (const child of [...space.today, ...space.pinned]) closeItem(data, child, id, 'removed')
  if (data.lastSpaceId === id) data.lastSpaceId = spaceAfterRemoval(data.spaces, id)
  data.spaces.splice(data.spaces.indexOf(space), 1)
  numberUnnamedSpaces(data.spaces)
  if (data.settings.defaultSpace === id) delete data.settings.defaultSpace
  if (data.settings.defaultLittleSpace === id) delete data.settings.defaultLittleSpace
  data.settings.routes = data.settings.routes.filter((r) => r.target !== id)
  return true
}

export function changeProfile(data: Workspace, spaceId: ID, profileId: ID) {
  const space = spaceById(data, spaceId)
  if (!data.profiles.some((p) => p.id === profileId)) return
  if (space.profileId !== profileId) forgetSavedPulls(data, space.pinned)
  space.profileId = profileId
  repairSelections(data)
}

// Split View in Today borrows a saved tab's live pages. The original
// row keeps its name, home URL, profile and position. Give its sleeping
// pages fresh IDs so reopening it cannot steal the split's webviews.
function detachPinnedPages(pin: Tab): Tab {
  const live: Tab = {
    kind: 'tab',
    id: uid(),
    pages: pin.pages.map((p) => ({ ...p })),
    activePage: pin.activePage,
    axis: pin.axis,
    weights: [...pin.weights],
    lastActive: Date.now(),
  }
  const active = pin.pages.findIndex((p) => p.id === pin.activePage)
  pin.pages = pin.pages.map((p) => ({ ...p, id: uid() }))
  pin.activePage = pin.pages[active].id
  return live
}

function borrowPin(data: Workspace, pin: Tab, spaceId: ID): Tab {
  const live = detachPinnedPages(pin)
  closeItem(data, pin.id, spaceId)
  return live
}

// Command-clicking a Favorite keeps the running page alive at the top
// of Today, even when its current address is already its home address.
export function separateSavedTab(data: Workspace, id: ID, spaceId: ID, pageId?: ID) {
  const tab = tabById(data, id)
  const pos = locate(data, id, spaceId)
  if (!tab || !pos || pos.spaceId !== spaceId || pos.zone === 'today' || tab.pages.some((p) => !p.home))
    return
  if (
    pos.zone !== 'favorites' &&
    (tab.pages.length !== 1 || tab.pages[0].url === tab.pages[0].home?.url)
  )
    return
  if (pageId && tab.pages.some((p) => p.id === pageId)) tab.activePage = pageId
  const live = detachPinnedPages(tab)
  tab.pages.forEach(resetPage)
  insert(data, live, { spaceId, zone: 'today', index: 0 })
  selectTab(data, id, spaceId)
  return live.id
}

export function paneLabel({ name, icon }: PaneLabel) {
  return name || icon ? { ...(name && { name }), ...(icon && { icon }) } : undefined
}

// When the original row's label follows a departing pane, never let a
// different page inherit the same name or icon by accident.
function releasePaneLabel(tab: Tab, page: Page) {
  if (!page.pane) return
  if (page.pane.name && page.pane.name === tab.name) delete tab.name
  if (page.pane.icon && page.pane.icon === tab.icon) delete tab.icon
}

// Once a page stands alone, its label belongs to its new sidebar row.
// A separate copy of the label must not resurface after another rename.
export function restorePaneLabel(tab: Tab) {
  const page = tab.pages[0]
  if (tab.pages.length !== 1 || !page.pane) return
  tab.name = page.pane.name
  tab.icon = page.pane.icon
  delete page.pane
}

export function combine(
  data: Workspace,
  targetId: ID,
  sourceId: ID,
  axis: Axis,
  before: boolean,
  spaceId: ID,
  placement?: import('./splitDrop').Placement,
) {
  if (sourceId === targetId) return false
  const target = tabById(data, targetId)
  const source = tabById(data, sourceId)
  const src = locate(data, sourceId, spaceId)
  const dest = locate(data, targetId, spaceId)
  if (!target || !source || !src || !dest || src.spaceId !== dest.spaceId) return false
  const index = placement?.index ?? (before ? 0 : target.pages.length)
  if (!Number.isInteger(index) || index < 0 || index > target.pages.length) return false
  if (placement?.kind === 'replace') {
    // Preserve the displaced pane in the source row with the very same
    // page ID. No page is closed, archived or reloaded by an exchange.
    if (source.pages.length !== 1 || target.pages.length < 2 || index >= target.pages.length)
      return false
    retainPaneOpener(data, source)
    const incoming = source.pages[0]
    const previous = target.pages[index]
    if (source.name || source.icon) incoming.pane = paneLabel(source)
    delete source.name
    delete source.icon
    releasePaneLabel(target, previous)
    target.pages[index] = incoming
    source.pages[0] = previous
    restorePaneLabel(source)
    source.activePage = previous.id
    setZone(source, src.zone !== 'today')
    setZone(target, dest.zone !== 'today')
    selectTab(data, targetId, dest.spaceId, incoming.id)
    return true
  }
  if (target.pages.length + source.pages.length > MAX_PANES) return false
  // The two drop targets have different semantics in Arc. A sidebar
  // drop combines rows in the target's slot, even in a pinned folder.
  // The edge of a page borrows running documents into a Today split.
  const inRow = placement?.surface === 'row' && dest.zone !== 'favorites'
  const copy = inRow && placement?.copy
  const move = !copy && (src.zone === 'today' || (inRow && src.zone === 'pinned'))
  const inPlace = inRow || dest.zone === 'today'
  if (inPlace) retainPaneOpener(data, target)
  if (move) retainPaneOpener(data, source)
  const incoming = copy ? copyPages(source) : move ? source : borrowPin(data, source, src.spaceId)
  if (move) {
    listAt(data, src)!.splice(src.index!, 1)
    forgetVisit(data, source.id)
    delete data.items[source.id]
  }
  const split = inPlace ? target : borrowPin(data, target, dest.spaceId)
  if (split.pages.length === 1 && (split.name || split.icon)) split.pages[0].pane = paneLabel(split)
  if ((move || copy) && incoming.pages.length === 1 && (source.name || source.icon))
    incoming.pages[0].pane = paneLabel(source)
  split.weights = insertionWeights(split.weights, index, incoming.pages.length)
  split.pages.splice(index, 0, ...incoming.pages)
  split.axis = axis
  if (inPlace) {
    setZone(split, dest.zone === 'pinned')
    detachPull(split)
    if (move && split.referrerId === sourceId) delete split.referrerId
  } else insert(data, split, { spaceId: dest.spaceId, zone: 'today' })
  repairSelections(data)
  selectTab(data, split.id, dest.spaceId, incoming.activePage)
  return true
}

export function extractPage(tab: Tab, pageId: ID) {
  const index = tab.pages.findIndex((p) => p.id === pageId)
  if (index === -1 || tab.pages.length <= 1) return
  const [page] = tab.pages.splice(index, 1)
  if (page.id === tab.activePage) tab.activePage = tab.pages[Math.min(index, tab.pages.length - 1)].id
  tab.weights.splice(index, 1)
  tab.weights = normalise(tab.weights)
  releasePaneLabel(tab, page)
  restorePaneLabel(tab)
  return page
}

export function separatePage(data: Workspace, tabId: ID, pageId: ID, spaceId: ID, close = false) {
  const tab = tabById(data, tabId)
  const pos = locate(data, tabId, spaceId)
  if (!tab || !pos) return
  const page = extractPage(tab, pageId)
  if (!page) return
  if (close) {
    delete page.home
    const closed = tabFor(page)
    restorePaneLabel(closed)
    archiveTab(data, closed, { spaceId, zone: 'today', index: 0 }, 'closed')
    return
  }
  const separate = addTab(data, page, { ...pos, index: pos.index! + 1 })
  restorePaneLabel(separate)
  return separate.id
}

export function splitApart(data: Workspace, tabId: ID, spaceId: ID) {
  const tab = tabById(data, tabId)
  if (!tab || tab.pages.length < 2) return
  const active = tab.activePage
  let id = tab.id
  for (const page of tab.pages.slice(1).reverse()) {
    const newId = separatePage(data, tabId, page.id, spaceId)
    if (page.id === active && newId) id = newId
  }
  selectTab(data, id, spaceId)
}

// Full validation shares the page ID set between all tabs. A local
// edit with unchanged page identities can validate just the edited tab.
export function validateTab(item: Tab, pages = new Set<ID>()) {
  if (
    item.kind !== 'tab' ||
    !item.pages.length ||
    item.pages.length > MAX_PANES ||
    item.pages.length !== item.weights.length ||
    !['horizontal', 'vertical'].includes(item.axis) ||
    item.weights.some((w) => !Number.isFinite(w) || w < 0) ||
    Math.abs(item.weights.reduce((a, b) => a + b, 0) - 1) > 0.00001 ||
    !item.pages.some((p) => p.id === item.activePage)
  )
    throw Error('Invalid split')
  if (
    item.todayGroup &&
    (typeof item.todayGroup.id !== 'string' ||
      !item.todayGroup.id ||
      typeof item.todayGroup.title !== 'string' ||
      !item.todayGroup.title.trim() ||
      item.todayGroup.title.length > 160 ||
      (item.todayGroup.color !== undefined && !groupColor(item.todayGroup.color)) ||
      (item.todayGroup.unnamed !== undefined && item.todayGroup.unnamed !== true) ||
      item.pages.some((page) => !!page.home))
  )
    throw Error('Invalid Today tab group')
  for (const page of item.pages) {
    if (
      !page.id ||
      pages.has(page.id) ||
      (page.referrerPageId !== undefined && typeof page.referrerPageId !== 'string') ||
      (page.pane !== undefined &&
        (!page.pane ||
          typeof page.pane !== 'object' ||
          Array.isArray(page.pane) ||
          (page.pane.name !== undefined && typeof page.pane.name !== 'string') ||
          (page.pane.icon !== undefined && typeof page.pane.icon !== 'string'))) ||
      !(documentURL(page.url) || internalURL(page.url)) ||
      (page.home && !documentURL(page.home.url) && !internalURL(page.home.url))
    )
      throw Error('Invalid page')
    pages.add(page.id)
  }
}

// Validate on disk reads and imports. Workspaces form a forest. Shared favorites
// live once under a profile even when several spaces use that same profile.
export function validateWorkspace(data: Workspace) {
  validateTabTimes(data)
  if (
    data?.schema !== 1 ||
    !Array.isArray(data.profiles) ||
    !data.profiles.length ||
    !Array.isArray(data.spaces) ||
    !data.spaces.length ||
    !data.settings ||
    !data.items ||
    !Array.isArray(data.archive) ||
    (data.archiveFolders !== undefined && !Array.isArray(data.archiveFolders)) ||
    !Array.isArray(data.boosts) ||
    !Array.isArray(data.media) ||
    !data.docs ||
    new Set(data.profiles.map((p) => p.id)).size !== data.profiles.length ||
    new Set(data.spaces.map((s) => s.id)).size !== data.spaces.length ||
    !data.spaces.some((s) => s.id === data.lastSpaceId)
  )
    throw Error('Invalid workspace')
  const seen = new Set<ID>()
  for (const folder of data.archiveFolders ?? []) {
    if (
      !folder?.id ||
      typeof folder.id !== 'string' ||
      seen.has(folder.id) ||
      folder.id in data.items ||
      typeof folder.name !== 'string' ||
      typeof folder.open !== 'boolean' ||
      !Number.isFinite(folder.when) ||
      !folder.from?.spaceId ||
      folder.from.zone !== 'pinned' ||
      (folder.from.index !== undefined &&
        (!Number.isSafeInteger(folder.from.index) || folder.from.index < 0)) ||
      (folder.icon !== undefined && typeof folder.icon !== 'string') ||
      !['closed', 'auto', 'cleared'].includes(folder.reason) ||
      !data.profiles.some((p) => p.id === folder.profileId)
    )
      throw Error('Invalid archived folder')
    seen.add(folder.id)
  }
  seen.clear()
  const pages = new Set<ID>()
  const visit = (id: ID, folders: boolean, depth = 0) => {
    const item = data.items[id]
    if (seen.has(id) || !item || item.id !== id || depth > 128) throw Error('Invalid sidebar reference')
    seen.add(id)
    if (item.kind === 'folder') {
      if (!folders) throw Error('Invalid folder position')
      item.children.forEach((child) => visit(child, true, depth + 1))
    } else {
      validateTab(item, pages)
    }
  }
  for (const profile of data.profiles) {
    if (profile.favorites.length > MAX_FAVORITES) throw Error('Too many Favorites')
    profile.favorites.forEach((id) => visit(id, false))
  }
  for (const s of data.spaces) {
    if (!data.profiles.some((p) => p.id === s.profileId)) throw Error('Invalid profile reference')
    if (!usableTheme(s.theme)) throw Error('Invalid Space theme')
    s.pinned.forEach((id) => visit(id, true))
    s.today.forEach((id) => visit(id, false))
    if (s.activeId && !tabInSpace(data, s, s.activeId)) throw Error('Invalid selection')
  }
  if (Object.keys(data.items).length !== seen.size) throw Error('Orphaned items')
  return data
}

export function removeDocument(data: Workspace, id: ID) {
  const doc = data.docs[id]
  if (!doc) return
  const url = 'arc://' + doc.type + '/' + id
  const keep = (tab: Tab) => {
    for (const page of [...tab.pages]) {
      if (page.url === url) extractPage(tab, page.id)
      else if (page.home?.url === url) page.home = bookmark(page)
    }
    return !tab.pages.some((p) => p.url === url)
  }
  for (const item of Object.values(data.items)) {
    if (item.kind === 'tab' && !keep(item)) {
      const pos = locate(data, item.id)
      if (pos) closeItem(data, item.id, pos.spaceId, 'removed')
    }
  }
  data.archive = readArchive(data).flatMap((entry) => {
    if (!entry.tab.pages.some((p) => p.url === url || p.home?.url === url)) return [entry]
    const tab = reopenedTab(entry.tab)
    return keep(tab) ? [{ ...entry, tab }] : []
  })
  delete data.docs[id]
}
