import type { MovedRows } from '../shared/extensionMove'
import type { LinkKeys } from '../shared/linkPreview'
import { isLibraryPage } from '../shared/libraryPages'
import { recentTabs, rememberRecent, switcherTab } from '../shared/switcher'
import { maxEnabled } from '../shared/max'
import { recordSwitch, type TabActivity } from '../shared/tabActivity'
import { retireNavigation } from '../shared/downloadNavigation'
import { applyWorkspacePatches, archivePatches } from '../shared/archivePatches'
import { canReopenFolder, type ClosedFolder } from '../shared/closedFolders'
import { pruneListings, setGroupFolded } from '../shared/folderListing'
import { useSyncExternalStore } from 'react'
import { shareSidebarOrder } from '../shared/sidebarOrder'
import { shareTabSearch } from '../shared/tabSearch'
import { livePages, departingPages } from '../shared/pageRetention'
import { isDraft, original, enablePatches, produce, produceWithPatches, type Patch } from 'immer'
import type {
  Bootstrap,
  LibrarySection,
  ChoicePreview,
  ArchivePreview,
  Events,
  MediaStatus,
  PermissionRequest,
  PageHistory,
} from '../shared/bridge'
import type { ArcSettingsPreview } from '../shared/arcPreferences'
import type { RecentService } from '../shared/preview'
import type { SplitDrop } from '../shared/splitDrop'
import { lastActive } from '../shared/tabTimes'
import type { ID, Page, Position, Tab, Theme, Workspace } from '../shared/types'
import {
  activePage,
  backToReferrer,
  findPage,
  locate,
  pageFor,
  profileFor,
  pinsCollapsed,
  spaceById,
  spaceAfterRemoval,
  tabById,
  tabInSpace,
  descendants,
  uid,
} from '../shared/workspace'
import { cloneTheme } from '../shared/themes'
import { developerMode } from '../shared/developerMode'
import { selectedPages, selectionPins } from '../shared/sidebarSelection'
import type { PageMenu } from '../shared/pageCommands'
import { webUIEntry, webDocumentURL, isNoticePage } from '../shared/webUI'
import { documentURL, routedSpace, sourceURL, webURL } from '../shared/urls'
import { localFile } from '../shared/localFile'
import { extensionDocumentKey } from '../shared/extensionOptions'

enablePatches()
export type { LibrarySection } from '../shared/bridge'
export type BarMode = 'new' | 'location' | 'split' | 'vertical' | 'move' | 'actions'
export interface Anchor {
  x: number
  y: number
  width: number
  height: number
}

// The first edit happens in the toolbar. Hand its selection and undo point
// to the same Command Bar used for ⌘L, without reselecting the address.
export interface DeveloperEdit {
  before: { text: string; start: number; end: number }
  start: number
  end: number
  inputType: string
}

export type Panel =
  | { kind: 'restoreData' }
  | { kind: 'performanceReview'; notice: import('../shared/backgroundCPU').PerformanceNotice }
  | { kind: 'blockers'; row: import('./common/Blockers').BlockerRow }
  | { kind: 'cast'; id: string; guestId: number; pageId: string; site?: string; supported?: boolean }
  | { kind: 'presentScreen'; question: import('../shared/display').ScreenQuestion }
  | {
      kind: 'bar'
      mode: BarMode
      compose?: boolean
      text?: string
      destination?: Position
      before?: boolean
      placement?: 'compact' | 'developer'
      developerEdit?: DeveloperEdit
      copyURL?: string
    }
  | { kind: 'plus' }
  | {
      kind: 'navigationMenu'
      id: ID
      url: string
      forward: boolean
      rows: import('../shared/backForward').NavigationRow[]
    }
  | { kind: 'sidebarMenu' }
  | { kind: 'spaceDialog'; id: ID; action: 'rename' | 'delete' | 'export'; to?: ID }
  | { kind: 'github'; spaceId: ID; id?: ID; setupTeam?: true; created?: Events['pullCreated'] }
  | { kind: 'translate'; id: ID }
  | { kind: 'translateSelection'; id: ID; url: string; document: string; text: string; target: string }
  | { kind: 'site'; cycle?: number; released?: boolean; details?: boolean }
  | { kind: 'theme'; spaceId: ID }
  | { kind: 'newSpace'; move?: ID[]; convert?: ID; swipe?: number }
  | { kind: 'newFolder'; spaceId: ID; profileId: ID; ids: ID[] }
  | { kind: 'editPin'; id: ID }
  | { kind: 'renameFavorite'; id: ID }
  | { kind: 'gift' }
  | { kind: 'shareGroup'; ids: ID[]; space?: ID }
  | { kind: 'shareBoost'; id: ID }
  | { kind: 'profile'; spaceId: ID; create?: boolean; profileId?: ID }
  | { kind: 'icon'; id: ID; space?: boolean }
  | { kind: 'folder'; id: ID; hover?: boolean }
  | { kind: 'pull'; id: ID }
  | { kind: 'appPreview'; id: ID }
  | { kind: 'recentPages'; id: ID; service: RecentService }
  | {
      kind: 'confirm'
      title: string
      description: string
      label: string
      action: string
      target?: string
    }
  | { kind: 'boost'; id: ID; fresh?: boolean }
  | {
      kind: 'capture'
      mode: 'area' | 'image' | 'full' | 'visible' | 'portrait'
      box?: { x: number; y: number; width: number; height: number }
    }
  | { kind: 'switcher'; ids: ID[]; index: number; keyIndex: number; started: number; modifier: string }
  | { kind: 'openIn' }
  | { kind: 'switchArc'; extension?: { ticket: string; profileId: string; id: string } }
  | { kind: 'import'; setup?: boolean }
  | {
      kind: 'importPreview'
      file: string
      text: string
      choices?: ChoicePreview
      archive?: ArchivePreview
      preferences?: ArcSettingsPreview
      setup?: boolean
    }
  | { kind: 'clearData'; profileId?: ID }
  | { kind: 'extensions' }
  | { kind: 'developer' }

export interface GuestState {
  profileId: ID
  tabZoom?: import('../shared/extensionZoom').TabZoom
  autoDiscardable?: boolean
  initialURL: string
  pendingVisit?: { url: string; kind: import('../shared/historyImport').VisitKind; redirects?: number }
  fileURL?: string
  guestId?: number
  blockedPopups?: number
  elsewhere?: boolean
  waitingForFrame?: boolean
  retryOptions?: number
  // Keep the new mount key after waking so the replacement id remains valid.
  discardKey?: string
  resuming?: boolean
  ticket?: string
  back: boolean
  forward: boolean
  loading: boolean
  loadStart?: number
  // Local to the guest. Focusing a tab never renews its navigation time.
  lastNavigation?: number
  hasDocument?: boolean
  httpResponseCode?: number
  openingTab?: { id: ID; spaceId: ID; previous: ID | null; routeRedirect?: boolean }
  painted?: boolean
  darkCanvas?: boolean
  highlight?: boolean
  language?: import('../shared/languages').PageLanguage
  audible: boolean
  media?: MediaStatus
  mediaStarted?: number
  lastVisibleSpace?: ID
  revisits?: number
  waitingForPicture?: number
  playerDismissed?: boolean
  color?: string
  error?: { code: number; reason: string; url: string; exitCode?: number }
  lastUsed: number
}

export interface BrowserState extends Omit<Bootstrap, 'revision'> {
  spaceId: ID
  selected: Record<ID, ID | null>
  selectedPanes: Record<ID, ID>
  mru: ID[]
  // Recent Tabs starts fresh in each window. Unlike the Command Bar's
  // mru list, it never inherits an ordering from the saved workspace.
  recentOrder: ID[]
  // Background opens and duplicates that haven't had focus in this window yet.
  pendingTabs: ID[]
  tabActivity: TabActivity[]
  previousTabs: { spaceId: ID; id?: ID }[]
  favoriteOnReturn?: { spaceId: ID; profileId: ID; tabId: ID; fallback: ID | null }
  awake: Record<ID, GuestState>
  inactivePages: Record<ID, { profileId: ID; discardedURL: string }>
  commandEditor?: { guestId: number; scope: import('../shared/commands').CommandEditScope }
  webUIHistory: Record<ID, PageHistory & { reload?: number; typedAt?: number; profileId?: ID }>
  multi: ID[]
  multiAnchor?: ID
  instant?: { ticket: ID; spaceId: ID; profileId: ID; query: string; active: boolean; failed?: boolean }
  tidyToday?: Record<ID, { key: string; phase: 'working' | 'settling' | 'done' }>
  pinRenames?: Record<ID, { was: string; name: string; token: string }>
  sidebarReveal?: { spaceId: ID; id: ID }
  sidebarRing?: { spaceId: ID; id: ID | null }
  closedFolders: ClosedFolder[]
  closedPins: { profileId: ID; spaceId: ID; id: ID; activePage: ID; pages: Page[]; when: number }[]
  peek?: Page
  // The Library remains mounted behind this independent Peek. Expanding it
  // returns to the Space the reader left, regardless of site routing rules.
  libraryPreview?: { id: ID; section: 'archive' | 'boosts'; spaceId: ID; profileId: ID; under?: Page }
  peekOwner?: ID
  peekNew?: ID
  peekClose?: { id: ID; reason: 'call' | 'escape'; expires: number }
  parked: Record<ID, Page>
  peekOrigins: Record<ID, { sourceId?: ID; rect: Anchor }>
  little?: Page
  littleTarget?: ID
  intro: boolean
  archiveEducation?: { profileId: ID; hours: number }
  sheet?: Events['sheet']
  extensionPanel?: NonNullable<Events['extensionPanel']>
  readingProfile?: ID
  panel?: Panel
  library?: LibrarySection
  lastLibrary: LibrarySection
  libraryDownload?: ID
  anchor?: Anchor
  editing?: { id: ID; space?: boolean; fresh?: boolean }
  developerDraft?: string
  themePreview?: Theme
  edge: boolean
  edgeFromKey?: boolean
  focused: boolean
  battery?: import('../shared/battery').BatteryState
  focusRevision: number
  fullscreen: boolean
  mediaFullscreen?: ID
  find?: {
    pageId: ID
    requestId?: number
    query: string
    matches: number
    current: number
    pending: boolean
    left?: boolean
  }
  sharing: import('../shared/display').Presentation[]
  permissions: PermissionRequest[]
  quietPermissions: PermissionRequest[]
  toast?: {
    message: string
    click?: 'dismiss' | 'keep'
    action?: string | (() => void)
    label?: string
    shareURL?: string
    restored?: ID
    waitForFocus?: boolean
    deletedFolder?: ID
    undoHint?: boolean
    sidebarKey?: string
    fullscreenPage?: ID
    performanceProfile?: ID
    fullscreenWindow?: string
    retry?: { pageId: ID; stroke: string; exitFullscreen?: boolean; offerId?: number }
    sequence: number
    leaving?: boolean
    swiped?: boolean
  }
  status?: { pageId: ID; url: string; leaving?: { keys?: LinkKeys } }
  linkKeys?: LinkKeys
  // A tab dropped on a collapsed heading stays open without becoming
  // that heading's preview until it comes back on screen.
  concealedPin?: ID
  drag?: {
    ids: ID[]
    external?: true
    pane?: { tabId: ID; from: number; to: number }
    collapsedHeader?: ID
    pageId?: ID
    x: number
    y: number
    dx: number
    dy: number
    tileWidth?: number
    slot?: number
    target?: Position
    over?: ID
    rowWidth?: number
    holding?: ID
    split?: SplitDrop
    splitCard?: { width: number; height: number }
    easel?: ID
  }
  // Ongoing transfers started here, independent of the shared Library.
  littleTransfers?: ID[]
  downloadPopup?: {
    id: ID
    profileId: ID
    appeared: number
    image?: string
    thumbnail?: boolean
    fading?: boolean
  }
  settingsSection: string
  shortcutRecording?: string
  editingZap?: boolean
  picker?: boolean
  pickedSelector?: { path: string; related?: string }
}

let state: BrowserState
let revision = 0
const listeners = new Set<() => void>()
type Edit = (state: BrowserState) => void
interface Change {
  label: string
  // A delete, Undo, Redo should also rearm the folder-first shortcut.
  folders?: { before: ClosedFolder[]; after: ClosedFolder[] }
  undo: Patch[]
  redo: Patch[]
}
const past: Change[] = []
const future: Change[] = []

export function get() {
  return state
}
export function isMac() {
  return state.platform === 'darwin'
}
export function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function useUI(): BrowserState
export function useUI<T>(select: (data: BrowserState) => T): T
export function useUI<T>(select?: (data: BrowserState) => T) {
  return useSyncExternalStore(subscribe, () => (select ? select(state) : state))
}
export function promotionSpace(s = state) {
  const target =
    s.options.mode === 'little'
      ? s.data.spaces.find((v) => v.id === s.littleTarget)
      : s.libraryPreview
        ? s.data.spaces.find((space) => space.id === s.libraryPreview?.spaceId)
        : s.peek && s.options.mode === 'browser'
          ? routedSpace(s.data, s.peek.url)
          : undefined
  return target || spaceById(s.data, s.spaceId)
}

function selection(s: BrowserState, data: Workspace) {
  const space = spaceById(data, s.spaceId)
  const profile = profileFor(data, space, s.options)
  const id = s.selected[space.id] === undefined ? space.activeId : s.selected[space.id]
  const tab = s.options.mode === 'little' ? undefined : tabById(data, id)
  const remembered = tab && tab.pages.length > 1 && s.selectedPanes[space.id]
  // A shared split in another window shows a still of each pane. Its
  // focus ring and address stay on the pane selected in this window.
  const local =
    remembered && s.awake[remembered]?.elsewhere
      ? tab?.pages.find((p) => p.id === remembered)
      : undefined
  const primary = s.little ?? local ?? (tab && activePage(tab))
  const page = s.peek ?? primary
  const status = page && s.awake[page.id]
  return { space, profile, tab, primary, page, status }
}

export function current(s = state) {
  return selection(s, s.data)
}

export function canCopyFromBar(s: BrowserState) {
  return s.panel?.kind === 'bar' && !!s.panel.copyURL
}

export function pageMenuState(s: BrowserState): PageMenu {
  const { tab, page, status, profile } = current(s)
  const siteProfile = s.data.profiles.find((p) => p.id === status?.profileId) ?? profile
  const stack = page && s.webUIHistory[page.id]
  return {
    developer: !!page && developerMode(siteProfile, page, s.data.settings.devLocalhost),
    library: s.library,
    selection: s.multi.length
      ? {
          rows: s.multi.length,
          pages: selectedPages(s.data, s.multi).length,
          pin: selectionPins(s.data, s.spaceId, s.multi)?.action,
        }
      : undefined,
    webUI: !!page && !!webUIEntry(page.url),
    notices: (!!page && isNoticePage(page.url)) || undefined,
    zoomDisabled: status?.tabZoom?.mode === 'disabled' || undefined,
    switching: s.panel?.kind === 'switcher',
    copyFromBar: canCopyFromBar(s) || undefined,
    mediaSidebar: s.mediaFullscreen ? !!s.edge : undefined,
    web: !!page && !!webURL(page.url),
    source: !!page && !!sourceURL(page.url),
    file: !!page && !!localFile(page.url),
    extension: !!page && !!extensionDocumentKey(page.url),
    easel: !!page?.url.startsWith('arc://easel/'),
    pinned: !!page?.home,
    peek: !!s.peek,
    peekTarget: s.peek ? promotionSpace(s).id : undefined,
    loading: !!status?.loading,
    back:
      !!status?.back ||
      !!stack?.index ||
      !!(page && (tab?.referrerId || page.referrerPageId) && backToReferrer(s.data, page.id, s.spaceId)),
    forward: !!status?.forward || (!!stack && stack.index < stack.entries.length - 1),
  }
}

// Before first paint the page and the toolbar use View → Appearance,
// including on a Space with its own contrasting sidebar ink.
export function darkAppearance(s: BrowserState) {
  const appearance = s.data.settings.appearance
  return appearance === 'auto' ? s.dark : appearance === 'dark'
}

// Window fullscreen with the Sidebar hidden keeps navigation on the
// page. This temporary toolbar must not change the window's preference.
export function usesToolbar(s: BrowserState) {
  return s.layout.toolbar || (s.fullscreen && s.layout.sidebarHidden && !s.mediaFullscreen)
}

// A general new-tab search travels with the window. An address edit,
// targeted insertion, move or split belongs to its original page or folder.
export function followsSpace(s: BrowserState) {
  const panel = s.panel
  return (
    s.options.mode === 'browser' &&
    panel?.kind === 'bar' &&
    (panel.mode === 'new' || panel.mode === 'actions') &&
    !panel.destination &&
    !panel.placement
  )
}

export function pendingSplit(s: BrowserState) {
  const bar = s.panel
  if (
    bar?.kind === 'bar' &&
    (bar.mode === 'split' || bar.mode === 'vertical') &&
    !s.mediaFullscreen &&
    !s.peek
  )
    return bar
  return undefined
}
export function pageAddress(page: Page, s = state) {
  const stack = s.webUIHistory[page.id]
  const url = stack?.entries[stack.index]?.url
  return url && webDocumentURL(url, page.url) === page.url ? url : page.url
}

export function pageById(s: BrowserState, id: ID) {
  if (s.peek?.id === id) return s.peek
  if (s.little?.id === id) return s.little
  if (s.libraryPreview?.under?.id === id) return s.libraryPreview.under
  const parked = Object.values(s.parked).find((p) => p.id === id)
  if (parked) return parked
  return current(s).tab?.pages.find((page) => page.id === id) ?? findPage(s.data, id)?.page
}

// A Peek is attached to a tab. Selecting a different tab hides the card
// without tearing down its guest or losing scroll position and form state.
export function syncPeeks(s: BrowserState, id?: ID | null) {
  if (!s.libraryPreview && s.peekOwner === id && s.peek) return
  if (s.peek && s.peekOwner) s.parked[s.peekOwner] = s.peek
  s.peek = id ? s.parked[id] : undefined
  if (id && s.peek) delete s.parked[id]
  s.peekOwner = s.peek && id ? id : undefined
  s.peekNew = undefined
}

export function peekOn(s: BrowserState, id: ID) {
  return s.peekOwner === id ? s.peek : s.parked[id]
}

export function selectInWindow(s: BrowserState, id: ID | null, spaceId = s.spaceId, selected?: Tab) {
  if (id && id !== s.selected[s.spaceId]) {
    const target = spaceById(s.data, spaceId)
    recordSwitch(s.tabActivity, target.profileId, id, Date.now())
  }
  s.library = undefined
  s.spaceId = spaceId
  s.sidebarRing = undefined
  s.selected[spaceId] = id
  const group = id && (selected ?? tabById(s.data, id))?.todayGroup
  if (group) setGroupFolded(s.layout, group.id, false)
  if (s.instant) s.instant.active = false
  syncPeeks(s, id)
  s.find = undefined
  s.multi = []
  s.status = undefined
  if (id) s.mru = [id, ...s.mru.filter((i) => i !== id)].slice(0, 80)
}

export function queueBackgroundTabs(s: BrowserState, ids: ID[]) {
  s.pendingTabs = [...ids, ...s.pendingTabs].slice(0, 80)
  s.recentOrder = rememberRecent(s.recentOrder, ids)
}

export function guestState(page: Page, profileId: ID): GuestState {
  return {
    profileId,
    initialURL: page.url,
    back: false,
    forward: false,
    loading: true,
    loadStart: performance.now(),
    audible: false,
    lastUsed: Date.now(),
  }
}
export function wake(s: BrowserState, page: Page, profileId: ID) {
  if (s.inactivePages[page.id]) delete s.inactivePages[page.id]
  const runtime = s.awake[page.id]
  if (
    documentURL(page.url) &&
    (runtime?.profileId !== profileId ||
      localFile(runtime.initialURL)?.id !== localFile(page.url)?.id ||
      extensionDocumentKey(runtime.initialURL) !== extensionDocumentKey(page.url))
  )
    s.awake[page.id] = guestState(page, profileId)
}

function reconcile(s: BrowserState, previous?: Workspace) {
  if (s.options.mode === 'settings') return
  // Only transient UI changes here. Read the committed tree directly,
  // including when reconciling a foreign patch or a restored window.
  const data = isDraft(s.data) ? original(s.data)! : s.data
  pruneListings(data, s.layout)
  for (const id of Object.keys(s.layout.folders))
    if (data.items[id]?.kind !== 'folder') delete s.layout.folders[id]
  for (const id of Object.keys(s.layout.collapsed))
    if (!data.spaces.some((sp) => sp.id === id)) delete s.layout.collapsed[id]
  if (!data.spaces.some((space) => space.id === s.spaceId))
    s.spaceId =
      previous && s.options.mode === 'browser'
        ? spaceAfterRemoval(previous.spaces, s.spaceId, data.spaces)
        : data.spaces[0].id
  const { space, profile } = selection(s, data)
  if (s.readingProfile && s.readingProfile !== profile.id) s.readingProfile = undefined
  if (
    s.instant &&
    (!maxEnabled(s, 'instantLinks') ||
      !data.spaces.some((sp) => sp.id === s.instant?.spaceId && sp.profileId === s.instant.profileId))
  )
    s.instant = undefined
  if (s.multi.length) {
    const members = new Set([...profile.favorites, ...descendants(data, space.pinned), ...space.today])
    if (s.multi.some((id) => !members.has(id))) s.multi = s.multi.filter((id) => members.has(id))
  }
  if (s.multiAnchor && !s.multi.includes(s.multiAnchor)) s.multiAnchor = undefined
  // A second window can move or archive the picked items while the name
  // sheet is open. Never group a partial selection or move it across Profiles.
  const sheet = s.panel
  if (
    sheet?.kind === 'newFolder' &&
    (sheet.spaceId !== space.id ||
      sheet.profileId !== profile.id ||
      sheet.ids.length !== s.multi.length ||
      sheet.ids.some((id, i) => s.multi[i] !== id))
  )
    hidePanel(s)
  const selectedId = s.selected[space.id]
  if (selectedId && (!tabInSpace(data, space, selectedId) || tabById(data, selectedId)?.sleeping))
    s.selected[space.id] = space.activeId
  const { tab } = selection(s, data)
  // A Profile swap can temporarily take a Favorite out of this window.
  // Any subsequent choice supersedes that selection, as does removing
  // the Favorite, putting it to sleep or restoring a different sidebar.
  const prior = s.favoriteOnReturn
  if (
    prior &&
    (prior.spaceId !== space.id ||
      (tab?.id ?? null) !== prior.fallback ||
      !data.profiles.some((p) => p.id === prior.profileId && p.favorites.includes(prior.tabId)) ||
      tabById(data, prior.tabId)?.sleeping)
  )
    delete s.favoriteOnReturn
  if (s.pendingTabs.length) {
    const pending = s.pendingTabs.filter((id) => id !== tab?.id && tabById(data, id))
    if (pending.length !== s.pendingTabs.length) s.pendingTabs = pending
  }
  if (
    s.concealedPin &&
    (s.concealedPin !== tab?.id ||
      !space.pinned.includes(s.concealedPin) ||
      !pinsCollapsed(data, space, s.layout))
  )
    s.concealedPin = undefined
  if (s.libraryPreview) {
    const preview = s.libraryPreview
    if (s.peek?.id !== preview.id) s.libraryPreview = undefined
    else if (space.id !== preview.spaceId || profile.id !== preview.profileId) {
      // A paired window may have removed the Space while the preview was open.
      s.libraryPreview = undefined
      s.peek = s.peekNew = undefined
      syncPeeks(s, tab?.id)
    }
  }
  if (s.peekOwner && s.peekOwner !== tab?.id) syncPeeks(s, tab?.id)
  if (
    s.status &&
    (s.peek
      ? s.peek.id !== s.status.pageId
      : s.little
        ? s.little.id !== s.status.pageId
        : !tab?.pages.some((p) => p.id === s.status?.pageId))
  )
    s.status = undefined
  if (s.developerDraft !== undefined || (s.panel?.kind === 'bar' && s.panel.placement === 'developer')) {
    // A draft is window-local, never part of Page or Workspace. A Space
    // change on the same Favorite also ends the edit.
    const before = current(state)
    const { page } = selection(s, data)
    if (
      !page ||
      page.id !== before.page?.id ||
      page.url !== before.page.url ||
      space.id !== before.space.id ||
      profile.id !== before.profile.id ||
      !developerMode(
        data.profiles.find((p) => p.id === s.awake[page.id]?.profileId) ?? profile,
        page,
        data.settings.devLocalhost,
      )
    ) {
      s.developerDraft = undefined
      if (s.panel?.kind === 'bar' && s.panel.placement === 'developer') hidePanel(s)
    }
  }
  if (s.find && selection(s, data).page?.id !== s.find.pageId) s.find = undefined
  if (s.peekClose && s.peekClose.id !== s.peek?.id) s.peekClose = undefined
  if (s.toast?.retry && selection(s, data).page?.id !== s.toast.retry.pageId) s.toast = undefined
  if (s.toast?.restored && !data.items[s.toast.restored]) s.toast = undefined
  if (
    s.toast?.performanceProfile &&
    (s.toast.performanceProfile !== profile.id || !data.settings.performanceAlerts)
  )
    s.toast = undefined
  if (
    s.panel?.kind === 'performanceReview' &&
    (s.panel.notice.profileId !== profile.id || !data.settings.performanceAlerts)
  )
    hidePanel(s)
  const panel = s.panel
  if (panel?.kind === 'navigationMenu' || panel?.kind === 'translateSelection') {
    const active = selection(s, data).page
    if (
      active?.id !== panel.id ||
      active.url !== panel.url ||
      (panel.kind === 'translateSelection' && s.awake[panel.id]?.language?.document !== panel.document)
    )
      hidePanel(s)
  }
  if (panel?.kind === 'switcher') {
    const remaining = panel.ids.filter((id) => switcherTab(data.items[id], s.pendingTabs))
    if (remaining.length !== panel.ids.length) {
      // Preserve the original order while Control is held. Closing the
      // foreground tab can also change the workspace's most recent tab.
      for (const id of recentTabs(data, tab?.id, s)) {
        if (remaining.length === 5) break
        if (!remaining.includes(id)) remaining.push(id)
      }
      if (!remaining.length) hidePanel(s)
      else {
        const after = (i: number) => {
          const next = remaining.indexOf(panel.ids[i])
          return next >= 0 ? next : Math.min(i, remaining.length - 1)
        }
        panel.keyIndex = after(panel.keyIndex)
        panel.index = after(panel.index)
        panel.ids = remaining
      }
    }
  }
  if (s.toast?.deletedFolder && data.items[s.toast.deletedFolder]) s.toast = undefined
  if (s.closedFolders.length) {
    const remaining = s.closedFolders.filter((record) => canReopenFolder(data, record))
    if (remaining.length !== s.closedFolders.length) s.closedFolders = remaining
  }
  if (s.closedPins.length) {
    const remaining = s.closedPins.filter((entry) => {
      const item = tabById(data, entry.id)
      if (!item?.sleeping || item.pages.length !== entry.pages.length) return false
      const pos = locate(data, item.id, entry.spaceId)
      return (
        !!pos &&
        pos.zone !== 'today' &&
        spaceById(data, pos.spaceId).profileId === entry.profileId &&
        item.pages.every(
          (p, i) => p.id === entry.pages[i].id && p.home?.url === entry.pages[i].home?.url,
        )
      )
    })
    if (remaining.length !== s.closedPins.length) s.closedPins = remaining
  }
  for (const [id, history] of Object.entries(s.webUIHistory)) {
    const page = pageById(s, id)
    if (!page || page.url !== webDocumentURL(history.entries[history.index].url, page.url)) {
      delete s.webUIHistory[id]
    } else if (history.profileId) {
      // A moved page can keep its identity. Do not carry searches across
      // Profiles, including searches further back in the navigation list.
      const owner = findPage(data, id)
      const position = owner && locate(data, owner.tab.id, s.spaceId)
      const profileId = position ? spaceById(data, position.spaceId).profileId : profile.id
      if (profileId !== history.profileId) delete s.webUIHistory[id]
    }
  }
  const live = livePages(data, isDraft(s.awake) ? original(s.awake)! : s.awake)
  if (data !== previous) {
    const markers = isDraft(s.inactivePages) ? original(s.inactivePages)! : s.inactivePages
    const retained = livePages(data, markers)
    for (const id of Object.keys(markers))
      if (!retained.has(id) || live.has(id)) delete s.inactivePages[id]
  }
  if (s.libraryPreview?.under) live.add(s.libraryPreview.under.id)
  for (const [owner, preview] of Object.entries(s.parked)) {
    const parent = tabById(data, owner)
    const pos = parent && locate(data, owner, s.spaceId)
    if (
      !parent ||
      parent.sleeping ||
      !pos ||
      spaceById(data, pos.spaceId).profileId !== s.awake[preview.id]?.profileId
    ) {
      delete s.parked[owner]
    } else live.add(preview.id)
  }
  for (const id of Object.keys(s.peekOrigins))
    if (id !== s.peek?.id && !live.has(id)) delete s.peekOrigins[id]
  for (const id of Object.keys(s.awake)) {
    if (!live.has(id) && s.little?.id !== id && s.peek?.id !== id) delete s.awake[id]
  }
  if (s.intro) return
  for (const page of [...(tab?.pages ?? []), s.little, s.peek]) {
    if (page) wake(s, page, profile.id)
  }
}

// Remember what this window actually showed, independent of recency saved
// on disk. Ordinary Close looks only one step back, even if that tab has
// since closed. Quiet Favorites can go farther. A pane isn't another tab.
function reconciled(next: BrowserState, local = false) {
  return produce(next, (s) => {
    reconcile(s, state.data)
    const timer = next.data.settings.memorySaver
    const old = state.data.settings.memorySaver
    if (
      timer?.enabled &&
      (!old?.enabled ||
        old.level !== timer.level ||
        (timer.level === 'timer' &&
          next.data.settings.sleepMinutes !== state.data.settings.sleepMinutes))
    ) {
      // As in Chromium, enabling the policy or changing the level
      // starts a fresh interval even on an already hidden page.
      const now = Date.now()
      for (const live of Object.values(s.awake)) live.lastUsed = now
    }
    const previous = current(state).tab
    const before = previous?.id
    const tab = selection(s, next.data).tab
    const switched = state.spaceId !== s.spaceId || before !== tab?.id
    // A patch from the other owner of a shared split must not replace
    // the selection we will return to here.
    if (
      local &&
      (switched ||
        previous?.activePage !== tab?.activePage ||
        previous?.pages.length !== tab?.pages.length)
    ) {
      if (tab && tab.pages.length > 1) s.selectedPanes[s.spaceId] = tab.activePage
      else delete s.selectedPanes[s.spaceId]
    }
    if (switched && tab) s.recentOrder = rememberRecent(s.recentOrder, [tab.id])
    if (switched) {
      // A Favorite has no single parent Space. Keep the last place each
      // live pane appeared in this window, even past the recent-tab limit.
      for (const page of previous?.pages ?? []) {
        const live = s.awake[page.id]
        if (live) {
          live.lastVisibleSpace = state.spaceId
          if (!tab?.pages.some((p) => p.id === page.id)) live.lastUsed = Date.now()
        }
      }
      // A pane that stays visible in a shared Favorite hasn't been
      // revisited. Count returns only while the same page stays live.
      for (const page of tab?.pages ?? []) {
        const live = s.awake[page.id]
        if (live?.lastVisibleSpace && !previous?.pages.some((p) => p.id === page.id))
          live.revisits = Math.min(16, (live.revisits ?? 0) + 1)
      }
      s.previousTabs = [
        { spaceId: state.spaceId, id: before },
        ...state.previousTabs.filter((tab) => tab.id !== before),
      ].slice(0, 80)
    }
  })
}

function dataOnly(patches: Patch[]) {
  return patches.filter((p) => p.path[0] === 'data').map((p) => ({ ...p, path: p.path.slice(1) }))
}

function reuseIndexes(before: Workspace, after: Workspace, patches: Patch[]) {
  const tabs = shareSidebarOrder(before, after, patches)
  if (tabs) shareTabSearch(before, after, tabs)
}

function commit(edit: Edit, label?: string, moved?: MovedRows) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const [next, patches, inverse] = produceWithPatches(state, (draft) => {
      edit(draft)
      if (
        draft.toast?.fullscreenPage &&
        (draft.toast.fullscreenPage !== draft.mediaFullscreen || draft.edge || draft.panel)
      )
        draft.toast = undefined
      if (
        (draft.toast?.fullscreenWindow || draft.toast?.retry?.exitFullscreen) &&
        (!draft.fullscreen ||
          draft.mediaFullscreen ||
          draft.edge ||
          draft.panel ||
          (draft.toast.retry?.exitFullscreen && (draft.find || draft.library || draft.peek)))
      )
        draft.toast = undefined
      if (draft.editing && draft.pinRenames?.[draft.editing.id])
        delete draft.pinRenames[draft.editing.id]
      if (
        draft.edgeFromKey &&
        (!draft.edge || !(draft.layout.sidebarHidden || draft.mediaFullscreen) || !draft.focused)
      )
        draft.edgeFromKey = undefined
      if (
        draft.sidebarRing &&
        (draft.panel ||
          draft.find ||
          draft.editing ||
          draft.library ||
          !draft.focused ||
          draft.layout.sidebarHidden ||
          usesToolbar(draft) ||
          draft.spaceId !== draft.sidebarRing.spaceId)
      )
        draft.sidebarRing = undefined
    })
    if (!patches.length) return
    const changes = archivePatches(state.data, next.data, dataOnly(patches))
    if (changes.length) {
      // A header's title and color live in the workspace, its disclosure
      // in this window. Report them together to extension listeners.
      const folded =
        state.layout.foldedGroups === next.layout.foldedGroups
          ? undefined
          : (next.layout.foldedGroups ?? null)
      const conflict = window.arc.commit(revision, changes, moved, folded)
      if (conflict) {
        state = reconciled({ ...state, data: conflict.data })
        revision = conflict.revision
        past.length = future.length = 0
        for (const notify of listeners) notify()
        if (conflict.rejected) {
          console.error('Sidebar transaction rejected', conflict.rejected)
          queueMicrotask(() => toast('That change could not be saved. Your previous tabs are intact.'))
          return
        }
        continue
      }
      revision++
      reuseIndexes(state.data, next.data, changes)
      if (label) {
        const folders =
          state.closedFolders !== next.closedFolders
            ? { before: state.closedFolders, after: next.closedFolders }
            : undefined
        past.push({
          label,
          undo: archivePatches(next.data, state.data, dataOnly(inverse)),
          redo: changes,
          folders,
        })
        if (past.length > 30) past.shift()
        future.length = 0
      }
    }
    state =
      next.data !== state.data ||
      next.spaceId !== state.spaceId ||
      (next.layout.collapsed !== state.layout.collapsed && !!next.concealedPin) ||
      next.peek !== state.peek ||
      next.little !== state.little ||
      (next.layout.folders !== state.layout.folders && !!next.layout.peeked) ||
      next.intro !== state.intro ||
      next.selected !== state.selected
        ? reconciled(next, true)
        : next
    for (const notify of listeners) notify()
    return
  }
  throw Error('Another window is editing this Space. Try again.')
}

export function update(edit: Edit) {
  commit(edit)
}
// Observe local sidebar edits only, excluding replicated changes, restores and undo.
const edits = new Set<(before: Workspace, after: Workspace) => void>()
export function observeEdits(fn: (before: Workspace, after: Workspace) => void) {
  edits.add(fn)
  return () => edits.delete(fn)
}
// Positional Undo must never revive a cleared archive or move a document
// back across a Profile boundary without confirmation.
export const irreversible = Symbol('irreversible')
export function organize(label: string | typeof irreversible, edit: Edit, moved?: MovedRows) {
  const before = state.data
  commit(edit, label === irreversible ? undefined : label, moved)
  if (before !== state.data) {
    if (label === irreversible) past.length = future.length = 0
    for (const fn of edits) fn(before, state.data)
  }
}

export function retireDownloadStep(data: Workspace, id: ID, previous: ID | null) {
  try {
    retireNavigation(past, data.spaces, id, previous, 'undo')
    retireNavigation(future, data.spaces, id, previous, 'redo')
  } catch {
    // As with an incoming change from another window, stale indexes
    // must not delete an unrelated tab on a later Undo.
    past.length = future.length = 0
  }
}

export function editLabels() {
  return { undo: past.at(-1)?.label, redo: future.at(-1)?.label }
}

let checkingEdit = false

// Keep the entry on its stack until every affected guest consents.
// A window may publish another edit while the native sheet is open.
export function undo(redo = false) {
  const source = redo ? future : past
  const change = source.at(-1)
  if (!change) return false
  if (checkingEdit) return true
  const patches = redo ? change.redo : change.undo
  const affected = () => {
    const previews = new Map(Object.entries(state.parked).map(([id, page]) => [id, page.id]))
    if (state.peek && state.peekOwner) previews.set(state.peekOwner, state.peek.id)
    return departingPages(state.data, applyWorkspacePatches(state.data, patches), previews)
  }
  const apply = () => {
    if (source.at(-1) !== change) return
    update((s) => {
      if (source.at(-1) !== change) return
      s.data = applyWorkspacePatches(s.data, patches)
      if (change.folders) {
        // A removed folder loses its per-window disclosure overrides.
        // Reinstate them only for folders actually reappearing this step.
        for (const tree of redo ? change.folders.before : change.folders.after) {
          const id = tree.folders[0].id
          if (!state.data.items[id] && s.data.items[id]?.kind === 'folder')
            Object.assign(s.layout.folders, tree.expanded)
        }
        s.closedFolders = redo ? change.folders.after : change.folders.before
      }
      s.spaceId = s.data.lastSpaceId
      s.selected = {}
      s.multi = []
      s.panel = undefined
      s.editing = undefined
      syncPeeks(s, current(s).tab?.id)
    })
    if (source.at(-1) !== change) return
    source.pop()
    ;(redo ? past : future).push(change)
  }
  try {
    const closing = affected()
    if (!closing.pages.length && !closing.tabs.length) apply()
    else {
      checkingEdit = true
      const previous = state.data
      const approvedPages = new Set(closing.pages)
      const approvedTabs = new Set(closing.tabs)
      void request('confirmPages', closing)
        .then((allow) => {
          if (!allow || source.at(-1) !== change) return
          if (state.data !== previous) {
            const next = affected()
            if (
              next.pages.some((id) => !approvedPages.has(id)) ||
              next.tabs.some((id) => !approvedTabs.has(id))
            )
              return
          }
          apply()
        })
        .catch(notifyError)
        .finally(() => {
          checkingEdit = false
        })
    }
    return true
  } catch {
    future.length = past.length = 0
    return false
  }
}

export function acceptRestore({ revision: next, data, owner }: Events['sidebarRestored']) {
  if (next <= revision) return
  revision = next
  past.length = future.length = 0
  state = produce({ ...state, data }, (s) => {
    if (s.options.mode === 'browser') {
      // Every restored page has a fresh ID. No old navigation or delayed
      // event is allowed to retarget it. Other windows keep their layouts.
      s.spaceId =
        owner || !data.spaces.some((space) => space.id === s.spaceId) ? data.lastSpaceId : s.spaceId
      s.selected = Object.fromEntries(
        data.spaces.map((space) => [space.id, owner ? space.activeId : null]),
      )
      s.selectedPanes = {}
      s.awake = {}
      s.inactivePages = {}
      s.mru = []
      s.recentOrder = []
      s.pendingTabs = []
      s.tabActivity = []
      s.previousTabs = []
      delete s.favoriteOnReturn
      s.multi = []
      s.closedPins = []
      s.closedFolders = []
      s.peek = undefined
      s.libraryPreview = undefined
      s.peekOwner = undefined
      s.peekNew = undefined
      s.peekClose = undefined
      s.parked = {}
      s.peekOrigins = {}
      s.panel = undefined
      s.library = undefined
      s.anchor = undefined
      s.editing = undefined
      s.themePreview = undefined
      s.drag = undefined
      s.find = undefined
      s.layout.folders = {}
      delete s.layout.peeked
      s.layout.collapsed = {}
      delete s.layout.foldedGroups
      s.permissions = []
      s.quietPermissions = []
      s.status = undefined
    }
    reconcile(s)
  })
  for (const notify of listeners) notify()
  if (owner) toast('Sidebar restored')
}

export function acceptPatch({ revision: next, patches }: Events['patch']) {
  if (next <= revision) return
  const data = applyWorkspacePatches(state.data, patches)
  reuseIndexes(state.data, data, patches)
  state = reconciled({ ...state, data })
  revision = next
  past.length = future.length = 0
  for (const notify of listeners) notify()
}

export function init(boot: Bootstrap) {
  revision = boot.revision
  const data = boot.data
  const options = boot.options
  const space = spaceById(data, options.spaceId ?? data.lastSpaceId)
  const selected: Record<ID, ID | null> = {
    ...Object.fromEntries(data.spaces.map((v) => [v.id, v.activeId])),
    ...boot.selected,
  }
  if (
    (!data.settings.restoreTabs || options.command === 'newTab' || options.url) &&
    options.mode === 'browser'
  )
    selected[space.id] = null
  const id = selected[space.id]
  state = {
    ...boot,
    spaceId: space.id,
    selected,
    selectedPanes: { ...boot.selectedPanes },
    lastLibrary: ['blank', 'incognito'].includes(options.mode)
      ? 'media'
      : (boot.initialLibrary ?? 'archive'),
    previousTabs: [],
    tabActivity: [],
    pendingTabs: [],
    recentOrder: id ? [id] : [],
    mru: [
      ...(id ? [id] : []),
      ...Object.values(data.items)
        .filter((i) => i.kind === 'tab' && i.id !== id && !i.sleeping)
        .sort(
          (a, b) =>
            (b.kind === 'tab' ? lastActive(data, b) : 0) - (a.kind === 'tab' ? lastActive(data, a) : 0),
        )
        .map((i) => i.id),
    ].slice(0, 80),
    awake: {},
    inactivePages: {},
    webUIHistory: {},
    parked: {},
    sharing: [],
    permissions: [],
    quietPermissions: [],
    peekOrigins: {},
    multi: [],
    closedPins: [],
    closedFolders: [],
    focused: !boot.inactive,
    focusRevision: 0,
    fullscreen: false,
    edge: false,
    intro: !data.onboarded && options.mode === 'browser',
    settingsSection: options.section ?? 'Account',
    little:
      options.mode === 'little' && options.url
        ? {
            ...pageFor(options.url),
            ...(boot.restoredPageId && { id: boot.restoredPageId }),
            ...(boot.restoredMuted && { muted: true }),
            ...(boot.initialChildId && { id: boot.initialChildId }),
          }
        : undefined,
    panel:
      (options.mode === 'little' || options.mode === 'incognito') && !options.url
        ? { kind: 'bar', mode: 'new' }
        : undefined,
  }
  reconcile(state)
  const tab = current(state).tab
  if (tab && tab.pages.length > 1) state.selectedPanes[space.id] ??= tab.activePage
  // If two windows displayed the same tab at quit, the first one owns
  // every pane. The duplicate will reclaim it when actually focused.
  if (boot.sharedTab) {
    for (const guest of Object.values(state.awake)) {
      guest.elsewhere = true
      guest.loading = false
    }
  }
}

export function cancelInstant() {
  const job = get().instant
  if (!job) return
  update((s) => {
    s.instant = undefined
  })
  void request('stopInstant', job.ticket).catch(() => {})
}

export function hidePanel(s: BrowserState) {
  // Commands and gestures can replace the editor before its exit animation
  // finishes. Keep the latest preview on every dismissal path.
  if (s.panel?.kind === 'theme' && s.themePreview) {
    const { spaceId } = s.panel
    const space = s.data.spaces.find((item) => item.id === spaceId)
    if (space) space.theme = cloneTheme(s.themePreview)
  }
  s.panel = undefined
  s.anchor = undefined
  s.themePreview = undefined
  s.editingZap = false
  s.picker = false
  s.pickedSelector = undefined
}
export function present(panel?: Panel, anchor?: Element | Anchor | null) {
  const rect = anchor instanceof Element ? anchor.getBoundingClientRect() : anchor
  update((s) => {
    hidePanel(s)
    if (panel?.kind === 'newSpace' || panel?.kind === 'bar') s.library = undefined
    if (panel?.kind === 'capture') s.toast = undefined
    s.panel = panel
    if (rect) s.anchor = { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  })
}
// The compact editor holds the rail while the pointer is over the
// page. Both the shell and a last-frame native page press dismiss it.
export function dismissBarOutside(inSidebar: boolean) {
  const state = get()
  if (state.panel?.kind !== 'bar' || state.sheet) return
  const closeRail = state.edge && state.panel.placement === 'compact' && !inSidebar
  update((s) => {
    hidePanel(s)
    if (closeRail) s.edge = false
  })
}

export function dismiss() {
  present()
}

// A confirmed transfer affects just the window that started it. Keep the
// last deliberate choice intact if the file is cancelled, hidden or removed.
export function libraryDestination(s = state, swipe = false): LibrarySection {
  const section = s.lastLibrary
  if (s.libraryDownload && !s.library) {
    const file = s.downloads.find((d) => d.id === s.libraryDownload)
    if (file && file.state !== 'cancelled' && file.profileId === current(s).profile.id)
      return 'downloads'
  }
  return swipe && section === 'boosts' ? 'media' : section
}

export function showLibrary(section?: LibrarySection) {
  update((s) => {
    hidePanel(s)
    s.find = undefined
    s.downloadPopup = undefined
    const offered =
      section &&
      ['blank', 'incognito'].includes(s.options.mode) &&
      !['media', 'downloads', 'documents'].includes(section)
        ? 'media'
        : section
    s.edge = false
    s.library = offered
    if (offered) {
      s.libraryDownload = undefined
      s.lastLibrary = offered
    }
  })
  // Each open window keeps its own destination. Only a newly opened
  // regular window inherits the latest choice on this Mac.
  if (state.options.mode === 'browser' && isLibraryPage(section))
    void request('rememberLibrary', section).catch(notifyError)
}

let timer: ReturnType<typeof setTimeout>
let sequence = 0
export function toast(
  message: string,
  label?: string,
  action?: string | (() => void),
  shareURL?: string,
  retry?: { pageId: ID; stroke: string; offerId?: number },
) {
  showToast({ message, action, label, shareURL, retry })
}
export function dismissToast(expected: number, swiped = false) {
  const note = get().toast
  if (note?.sequence !== expected || note.leaving) return
  clearTimeout(timer)
  update((s) => {
    if (s.toast?.sequence !== expected) return
    s.toast.leaving = true
    if (swiped) s.toast.swiped = true
  })
  // CSS owns the exit timing. A busy renderer can miss the whole
  // 82–134 ms interval before it even presents the first frame.
  // Keep a fallback for windows hidden before animationend.
  timer = setTimeout(() => finishToast(expected), 1200)
}

export function finishToast(expected: number) {
  const note = get().toast
  if (note?.sequence !== expected || !note.leaving) return
  clearTimeout(timer)
  update((s) => {
    if (s.toast?.sequence === expected) s.toast = undefined
  })
}

export function showToast(
  content: Omit<NonNullable<BrowserState['toast']>, 'sequence' | 'leaving' | 'swiped'>,
) {
  clearTimeout(timer)
  const next = ++sequence
  update((s) => {
    s.toast = { ...content, sequence: next }
  })
  const expire = () => dismissToast(next)
  const duration = content.performanceProfile
    ? 10_000
    : content.action || content.click || content.shareURL || content.sidebarKey
      ? 4850
      : 2600
  timer = setTimeout(expire, duration)
  if (!content.waitForFocus) return

  // Restoring into another window moves focus away from the notice.
  // Allow a short absence, then give the user a full interval to act.
  // A stale action should never resurface after a long time away.
  let active = true
  const stop = subscribe(focusChanged)
  function focusChanged() {
    const { focused, toast } = get()
    if (toast?.sequence !== next || toast.leaving) return stop()
    if (focused === active) return
    active = focused
    clearTimeout(timer)
    timer = setTimeout(expire, focused ? duration : 30_000)
  }
  focusChanged()
}

export function notifyError(error: unknown) {
  console.error(error)
  toast(
    error instanceof Error
      ? error.message.replace(/^Error invoking remote method .*?Error: /, '')
      : 'Unable to complete the action.',
  )
}

export function patchWorkspace(fn: (data: Workspace) => void) {
  update((s) => {
    fn(s.data)
  })
}
export const request = window.arc.request
export const liveViews = new Map<ID, Electron.WebviewTag>()
export const draftId = uid
