import type { ArcSiteLimits } from './extensionCompatibility'
import type { ArcSettingsPreview, ArcSwitch } from './arcPreferences'
import type { ScreenQuestion, Presentation, ShareSource, SurfaceKind } from './display'
import type { BuildNotice } from './updates'
import type { Patch } from 'immer'
import type {
  PullRequest,
  Bookmark,
  Download,
  HistoryEntry,
  ID,
  Mode,
  Page,
  SearchEngine,
  SiteSearch,
  Workspace,
  Zone,
} from './types'

export interface Snapshot {
  rejected?: string
  revision: number
  data: Workspace
}

export interface WindowLayout {
  sidebarWidth: number
  sidebarHidden: boolean
  toolbar: boolean
  folders: Record<ID, boolean>
  peeked?: Record<ID, ID[]>
  collapsed: Record<ID, boolean>
  foldedGroups?: Record<ID, boolean>
}

export interface PageHistory {
  entries: { url: string; title: string; favicon?: string }[]
  index: number
}

export type LibrarySection = import('./libraryPages').LibraryPage | 'history' | 'extensions' | 'tasks'

export type WindowSelections = Record<ID, ID | null>
export interface WindowState {
  activePageId?: ID
  highlighted?: ID[]
  selected?: WindowSelections
  selectedPanes?: Record<ID, ID>
  layout: WindowLayout
  spaceId: ID
  protectedIds: ID[]
  // Ephemeral preview page → owner tab in this window. Never persisted.
  peekOwners?: Record<ID, ID>
  paneCount?: number
  menu?: {
    web: boolean
    source?: boolean
    file?: boolean
    extension?: boolean
    easel?: boolean
    webUI?: boolean
    notices?: boolean
    zoomDisabled?: boolean
    switching?: boolean
    copyFromBar?: boolean
    // Omitted unless a page element owns the screen. In this case the
    // menu reflects the temporary overlay, independently of docking.
    mediaSidebar?: boolean
    developer?: boolean
    library?: LibrarySection
    selection?: { rows: number; pages: number; pin?: 'pin' | 'unpin' }
    pinned: boolean
    peek: boolean
    peekTarget?: ID
    loading: boolean
    back: boolean
    forward: boolean
  }
  little?: Page
}

export interface WindowOptions {
  mode: Mode
  url?: string
  profileId?: string
  spaceId?: string
  section?: string
  command?: string
}

export interface BrowserInfo {
  version: string
  architecture: string
  revision: string
  system: string
  engine: string
  electron: string
  javascript: string
  userAgent: string
  executable: string
  profilePath?: string
}
export interface Bootstrap extends Snapshot {
  hasLittleWindows: boolean
  initialLibrary?: import('./libraryPages').LibraryPage
  options: WindowOptions
  restoredPageId?: ID
  restoredMuted?: boolean
  initialChildId?: ID
  selected?: WindowSelections
  selectedPanes?: Record<ID, ID>
  inactive?: boolean
  sharedTab?: boolean
  buildNotice?: BuildNotice
  layout: WindowLayout
  windowId: number
  platform: NodeJS.Platform
  version: string
  chromium: string
  systemMasks?: import('./systemSymbols').SystemMasks
  floatingBoost?: boolean
  maxDisabledByPolicy?: boolean
  dark: boolean
  systemDark: boolean
  legacyScrollers?: boolean
  macOSMajor?: number
  accent?: string
  recovered: boolean
  downloads: Download[]
  quietDownloadProfiles?: ID[]
  defaultBrowser: boolean
  firstDay?: string
  hasCardPrint?: boolean
}

export type GuestOp =
  | 'playAfterHandoff'
  | 'exitPlayer'
  | 'pictureInPicture'
  | 'back'
  | 'forward'
  | 'reload'
  | 'hardReload'
  | 'recoverConnection'
  | 'stop'
  | 'devtools'
  | 'console'
  | 'network'
  | 'inspect'
  | 'print'
  | 'save'
  | 'history'
  | 'selection'
  | 'findSelection'
  | 'jumpSelection'
  | 'source'
  | 'loadSource'
  | 'openAddress'
  | 'restore'
  | 'fullCapture'
  | 'captureVisible'
  | import('./commands').DocumentEdit
export type DownloadOp =
  'open' | 'toggleOpen' | 'show' | 'cancel' | 'pause' | 'resume' | 'remove' | 'drag' | 'review'
export type WindowOp =
  | 'activateDrop'
  | 'close'
  | 'minimize'
  | 'hideArc'
  | 'hideOthers'
  | 'pasteMatch'
  | 'maximize'
  | 'fullscreen'
  | 'exitFullscreen'
  | 'hide'
  | 'quit'
  | 'closeLittle'
  | 'applyCookieControls'
  | 'applyGraphicsControls'
  | 'checkUpdates'
  | 'defaultBrowser'
  | 'stayOnTop'
  | 'revealData'
  | 'copyInfo'
  | 'about'
  | 'startDrag'
export type ClearKind =
  'history' | 'downloads' | 'permissions' | 'cache' | 'cookies' | 'cookiesOnly' | 'siteStorage'
export interface StoreUpdateStatus {
  automatic: boolean
  checked?: number
  state?: 'checking' | 'current' | 'updated' | 'review' | 'failed'
  version?: string
}
export interface ExtensionView {
  id: string
  key: ID
  kind: 'panel' | 'popup' | 'options' | 'tab'
  path: string
}

export interface ExtensionInfo {
  pendingInstall?: boolean
  limitedSites?: boolean
  siteLimits?: ArcSiteLimits
  searchOverride?: { name: string; template: string }
  nativeMessaging?: boolean
  keyword?: string
  historyAccess?: boolean
  topSitesAccess?: boolean
  notificationAccess?: boolean
  sessionsAccess?: boolean
  privacyAccess?: boolean
  privacyReview?: boolean
  rtcReview?: boolean
  fillReview?: boolean
  translationReview?: boolean
  referrerReview?: boolean
  doNotTrackReview?: boolean
  rtcController?: boolean
  privacySettings?: import('./extensionPrivacy').PrivacyValues
  privacyRestrictions?: import('./extensionPrivacy').PrivacyKey[]
  fontSettingsAccess?: boolean
  fontSettingCount?: number
  siteRulesAccess?: boolean
  siteRuleCount?: number
  readingListAccess?: boolean
  readingListEdit?: boolean
  bookmarksAccess?: boolean
  bookmarksEdit?: boolean
  updates?: StoreUpdateStatus
  id: string
  name: string
  version: string
  path: string
  description?: string
  permissions?: string[]
  optionalPermissions?: string[]
  hosts?: string[]
  unpacked?: boolean
  worker?: string
  commands?: { name: string; description: string; shortcut?: string }[]
  globalCommands?: string[]
  icon?: string
  action?: boolean
  disabled?: boolean
  shortcut?: string
  popup?: string
  options?: string
}
export interface NativeMenuItem {
  icon?: 'pullRequest'
  id?: string
  label?: string
  key?: string
  disabled?: boolean
  checked?: boolean
  submenu?: NativeMenuItem[]
  shareURL?: string
  optionId?: string | null
}
export interface LinkMessage {
  email?: { profileId: ID; template: string }
  id?: number
  childPageId?: ID
  childProfileId?: ID
  // Only a user-followed link may be routed. A running native child
  // always belongs to its source Profile.
  backgroundRoute?: 'link' | { spaceId: ID; profileId: ID }
  url: string
  rect?: { x: number; y: number; width: number; height: number }
  where: 'current' | 'foreground' | 'background' | 'little' | 'peek' | 'split' | 'window' | 'private'
  spaceId?: string
}
export interface PermissionRequest {
  id: ID
  guestId: number
  origin: string
  permission: string
  label: string
  quiet?: boolean
  device?: import('./devices').DeviceQuestion
  protocol?: { scheme: string; previous?: string }
  application?: { scheme: import('./appLinks').AppScheme; remember: boolean }
}
export interface MediaStatus {
  playing: boolean
  video: boolean
  duration: number
  position: number
  title: string
  artist: string
  artwork?: string
  pip: boolean
  // A site may declare a session without exposing a volume control
  // or handlers for both directions of the Play/Pause button.
  volume?: number
  canToggle: boolean
  muted: boolean
  next: boolean
  previous: boolean
  call?: {
    microphone: boolean
    camera: boolean
    canMicrophone: boolean
    canCamera: boolean
  }
}
export interface ChoicePreview {
  ticket: ID
  skipped: number
  sources: { name: string; count: number }[]
}

export interface ArchivePreview {
  ticket: ID
  skipped: number
  sources: {
    name: string
    original?: string
    example: string
    count: number
    auto: number
    splits?: number
    folders?: number
    oldest: number
    newest: number
  }[]
}

export interface ImportFile {
  archive?: ArchivePreview
  choices?: ChoicePreview
  preferences?: ArcSettingsPreview
  text: string
  name: string
}
export interface MenuPosition {
  x: number
  y: number
}

export type ScriptAction =
  | {
      type: 'create'
      spaceId: string
      url: string
      zone?: Zone
      placement?: { edge: 'first' | 'last' } | { side: 'before' | 'after'; anchor: string }
    }
  | { type: 'move'; spaceId: string; tabId: string; zone: Zone }
  | { type: 'focus'; spaceId: string }
  | { type: 'set'; spaceId: string; tabId: string; url: string }
  | { type: 'close' | 'select' | 'back' | 'forward' | 'reload' | 'stop'; spaceId: string; tabId: string }

export interface SitePrompt {
  kind: 'prompt'
  mode: 'prompt' | 'confirm' | 'alert'
  id: string
  pageId: ID
  guestId: number
  origin: string
  message: string
  initial: string
  repeat: boolean
}
export const promptLimit = 64 * 1024
export interface ProfileMove {
  name: string
  count: number
  destination?: 'profile'
}
export type SheetRequest =
  | SitePrompt
  | { id: string; kind: 'stalled'; pageId: ID; guestId: number; title: string; origin: string }
  | { id: string; kind: 'resubmit'; pageId: ID; guestId: number; origin: string }
  | { id: string; kind: 'quit'; relaunch?: boolean }
  | ({ id: string; kind: 'profileMove' } & ProfileMove)
  | {
      id: string
      kind: 'extensionReview'
      action: 'install' | 'keepOff' | 'enable' | 'update' | 'request'
      temporary?: boolean
      previousVersion?: string
      nextName?: string
      name: string
      icon?: string
      profile: string
      directory?: string
      extensionId: string
      version: string
      bindings?: string[]
      clearedShortcuts?: number
      globalKeyHints?: string[]
      disabled?: boolean
      limitedSites?: boolean
      siteLimits?: ArcSiteLimits
      search?: boolean
      nativeMessaging?: boolean
      access: string[]
    }
  | {
      id: string
      kind: 'install'
      limitedSites?: boolean
      name: string
      icon?: string
      access: string[]
      nativeMessaging?: boolean
      guestId: number
    }
export type SheetChoice = 'cancel' | 'accept' | 'suppress'
export const sheetActionDelay = 500
export function delayedSheet(sheet: SheetRequest) {
  return (
    sheet.kind === 'install' ||
    sheet.kind === 'extensionReview' ||
    sheet.kind === 'stalled' ||
    sheet.kind === 'resubmit'
  )
}
export interface TabPointer {
  grab?: { dx: number; dy: number; rowWidth: number; tileWidth?: number }
  point: { x: number; y: number }
  count: number
  single?: ID
}
export interface TabHover extends TabPointer {
  /** Supplied on release only. */
  reply?: number
}
export interface TabDestination {
  /** Omit the position when the user simply chose the window. */
  gap?: import('./standalone').DropGap
}
export interface TabChange {
  openerTabId?: number
  split?: import('./extensionSplits').SplitEdit
  highlight?: { pages: ID[]; spaceId: ID }
  zoom?:
    | { host: string; factor: number }
    | { host: string; mode: import('./extensionZoom').ZoomMode; owner: string }
  pinned?: boolean
  muted?: boolean
  move?: import('./extensionMove').ExtensionMove
  group?: import('./extensionGroups').GroupEdit
}

export type SearchSuggestion = string | { url: string; title?: string } | { calculator: string }
export type CommandBookmark = Bookmark & { id: string }
export interface CommandPages {
  history: HistoryEntry[]
  bookmarks?: CommandBookmark[]
  searches?: { template: string; visits: { term: string; urls: string[] }[] }
}

export interface CommandMemory {
  device?: string
  choice?: string
  usage: Record<string, number>
  activity?: Record<string, number>
}

export interface GraphicsControls {
  // Whether acceleration was allowed at launch. Hardware may be unavailable.
  active: boolean
  enabled: boolean
  managed: boolean
}
export interface CookieControls {
  active: boolean
  blocked: boolean
  managed: boolean
}

export interface Requests {
  boostPanel: [import('./boostPanel').BoostPanelRequest, boolean]
  themePanel: [import('./themePanel').ThemePanelRequest, boolean]
  chooseDocument: [string, { url: string; title: string } | null]
  documentLocation: [string, string | null]
  revealDocument: [string, void]
  sidebarSync: [import('./sidebarSync').SyncRequest, import('./sidebarSync').SyncReply]
  cookieControls: [boolean | undefined, CookieControls]
  graphicsControls: [boolean | undefined, GraphicsControls]
  secureDNS: [import('./dns').ResolverChoice | undefined, import('./dns').ResolverChoice]
  sheetAnswer: [
    { id: string; choice: SheetChoice | 'shown'; value?: string; silence?: boolean },
    boolean,
  ]
  sidebarBackups: [undefined, import('./recovery').BackupEntry[]]
  saveSidebar: [undefined, string]
  previewSidebar: [string, import('./recovery').BackupPreview]
  removeBackup: [string, void]
  restoreSidebar: [string, boolean]
  cast: [import('./cast').CastAction, ShareSource[] | boolean]
  shareSources: [{ id: string; type: Exclude<SurfaceKind, 'tab'> }, ShareSource[]]
  chooseDisplay: [{ id: string; source?: string; audio?: boolean }, void]
  stopDisplay: [string, void]
  switchDisplay: [{ id: string; guestId: number; pageId: string; url: string }, boolean]
  scriptReply: [{ ticket: string; ok: boolean; id?: string }, void]
  bootstrap: [undefined, Bootstrap]
  browserInfo: [undefined, BrowserInfo]
  fontFamilies: [undefined, string[]]
  sidebarSymbol: [string, string | undefined]
  activeSiteChoices: [{ profileId: ID }, string[]]
  pauseBusyTabs: [{ at: number; guests: number[] }, number]
  listening: [undefined, void]
  openSettingsManager: [ID, boolean]
  openManager: [{ profileId: ID; section: import('./savedData').ManagerSection }, void]
  buildAction: [BuildNotice & { action: 'dismiss' | 'open' }, void]
  window: [WindowOp, void]
  windowState: [WindowState, void]
  shieldPages: [
    boolean | 'zap' | { commandBar: number; editGuest?: number },
    import('./commands').CommandEditScope | undefined,
  ]
  protectedTabs: [undefined | 'otherWindows', ID[]]
  archivedAutomatically: [ID, void]
  rememberLibrary: [import('./libraryPages').LibraryPage, void]
  pullDetails: [ID, import('./pulls').PullDetails | null]
  pulls: [{ id: ID; refresh?: boolean }, { pulls: PullRequest[]; error?: string; fetched?: number }]
  previews: [{ ids: ID[]; refreshVisible?: boolean }, Record<ID, string>]
  essentialShortcuts: [undefined, void]
  openWindow: [WindowOptions, void]
  restoreLittle: [ID, number | null]
  focusRestoredLittle: [number, boolean]
  sidebarLittle: [ID, void]
  resetPins: [{ spaceId: ID; tabId?: ID; pageId?: ID }, void]
  muteTabs: [{ profileId: ID; mute: boolean }, void]
  tabDrag: [TabPointer | null, void]
  tabDrop: [{ reply: number; destination?: TabDestination }, void]
  transferTabs: [{ ids?: ID[]; spaceId?: ID; point?: { x: number; y: number }; active?: ID }, boolean]
  mainSpaces: [undefined, { id: ID; name: string; icon: string }[]]
  command: [{ id: string }, void]
  promoteLittle: [{ pageId: ID; spaceId: ID }, boolean]
  littleProfile: [{ pageId: ID; guestId: number; profileId: ID }, { url: string; spaceId: ID } | null]
  popupMenu: [{ id: number; point?: MenuPosition }, { origin: string; profileId: ID } | null]
  menu: [{ items: NativeMenuItem[]; point?: MenuPosition }, string | null]
  pointer: [undefined, { x: number; y: number }]
  sidebarArea: [{ x: number; y: number; width: number; height: number } | undefined, boolean]
  trackEdge: [boolean, { x: number; y: number } | undefined]
  share: [{ url: string; point: MenuPosition }, void]
  shareCapture: [{ image: string; point: MenuPosition; message?: boolean }, void]
  clipboard: [{ text?: string; link?: boolean }, string]
  pasteURLHint: [undefined, number | null]
  pasteURL: [{ change: number }, string | null]
  desktopPicture: [undefined, Uint8Array | undefined]
  calendarPreview: [import('./appPreview').PreviewQuery, import('./calendar').CalendarResult]
  recentPreview: [import('./preview').RecentQuery, HistoryEntry[]]
  mailPreview: [import('./appPreview').PreviewQuery, import('./appPreview').MailResult]
  toolbarColor: [{ id: number; dark: boolean }, string | undefined]
  captureViewport: [number, import('./capture').CapturedViewport | undefined]
  easelPreview: [import('./easelEmbed').PreviewRequest, string | undefined]
  liveCapture: [import('./capture').LiveRequest, string | undefined]
  easelLink: [{ doc: ID; id: ID }, import('./linkMetadata').CardPreview]
  copyAnnotation: [{ text?: string; image?: string }, string]
  pasteAnnotation: [string | undefined, { match?: boolean; text?: string; image?: Uint8Array }]
  copyEaselItem: [{ doc: ID; id: ID; image?: string }, void]
  pasteEaselItem: [ID, { item?: import('./types').EaselObject; text?: string; image?: Uint8Array }]
  copyQuote: [{ address: string; title: string; text: string; image: string }, string]
  openTypedLink: [string, 'opened' | 'cancel' | 'missing' | 'changed' | 'failed']
  readingList: [
    { profileId: ID; op: import('./readingList').ReadingOperation },
    import('./readingList').ReadingReply,
  ]
  commandPages: [{ profileId: ID; query: string }, CommandPages]
  bookmarks: [
    { profileId: ID; op: import('./bookmarks').BookmarkOperation },
    import('./bookmarks').BookmarkReply,
  ]
  visits: [import('./visits').HistoryPageQuery, import('./visits').HistoryPageResults]
  searchOffers: [{ profileId: ID }, SiteSearch[]]
  reviewSearchOffer: [{ profileId: ID; id: ID; op: 'activate' | 'dismiss' }, boolean]
  forgetVisits: [{ profileId: ID; rows: import('./visits').VisitRange[]; searchesOnly?: boolean }, void]
  history: [
    { profileId: ID; query?: string; limit?: number; offset?: number; ranked?: boolean },
    HistoryEntry[],
  ]
  visit: [
    {
      profileId: ID
      page: Bookmark
      count: boolean
      guestId?: number
      transition?: import('./historyImport').VisitKind
      attribution?: import('./historyImport').VisitAttribution
      failed?: boolean
    },
    void,
  ]
  permissionIcon: [{ profileId: ID; origin: string }, string | undefined]
  siteSearchIcon: [{ profileId: ID; template: string }, string | undefined]
  siteSearchHistory: [{ profileId: ID; id: ID; template: string }, import('./siteHistory').SiteVisit[]]
  commandSites: [ID, string[]]
  commandMemory: [{ profileId: ID; query: string }, CommandMemory]
  recordPick: [{ profileId: ID; query: string; choice: string }, void]
  forget: [{ profileId: ID; url: string }, void]
  siteUsage: [{ profileId: ID; origin: string }, { cookies: number; bytes?: number }]
  siteCounts: [ID, import('./siteInventory').SiteCounts]
  siteInventory: [ID, import('./siteInventory').SiteInventory]
  browsingCounts: [
    { profileId: ID; since: number },
    { pages: number; downloads: number; cache?: number; hasResources?: boolean },
  ]
  clear: [{ profileId: ID; kinds: ClearKind[]; since?: number; origin?: string }, void]
  resetProfileSettings: [{ profileId: ID; disable?: ID[]; siteData: boolean }, void]
  favicon: [{ id: number; url: string }, string | null]
  httpWarning: [{ id: number; url: string; code: number; proceed?: boolean }, string | undefined]
  failedCertificate: [
    { id: number; origin: string; reason: string },
    import('./networkFailure').CertificateInfo | undefined,
  ]
  guest: [
    {
      id: number
      op: GuestOp
      index?: number
      expectedURL?: string
      playerOrigin?: { x: number; y: number }
      transition?: import('./historyImport').VisitKind
    },
    PageHistory | string | void,
  ]
  linkImage: [
    { id: number; rect: { x: number; y: number; width: number; height: number } },
    string | null,
  ]
  nativePage: [import('./nativePage').PageRequest, unknown]
  authorizeDiscard: [string, boolean]
  prepareGuest: [
    {
      pageId: ID
      profileId: ID
      url: string
      discard?: string
      transition?: import('./historyImport').VisitKind
    },
    {
      source: string
      resumed: boolean
      unloaded?: boolean
      native?: import('./nativePage').PageKey
    } | null,
  ]
  canReclaim: [Requests['prepareGuest'][0], boolean]
  sharedTabFrame: [Requests['prepareGuest'][0], string | undefined]
  cloneHistory: [{ profileId: ID; pages: { from: ID; to: ID }[] }, void]
  feedback: ['snap' | 'reorder' | 'createSpace' | 'theme', void]
  grip: [{ id: number; area?: import('./windowDrag').Grip }, void]
  confirmProfileMove: [ProfileMove, SheetChoice]
  confirmPages: [ID[] | { pages: ID[]; tabs: ID[] }, boolean]
  cancelTabRequest: [string, void]
  guestInfo: [
    {
      id: number
      pinned: boolean
      peek: boolean
      shiftPeek: boolean
      peekPage: boolean
      canPreload?: boolean
      confirmingPeek: boolean
      zoom: number
      tabZoom?: import('./extensionZoom').TabZoom
      defaultZoom: number
      language?: { document: string; code: string }
      retry?: string
      autoPip: boolean
      caretBrowsing: boolean
      windowVideo?: 'playing' | 'floating'
      prepareVideo?: boolean
      visible: boolean
      active: boolean
      muted?: boolean
      ticket?: string
    },
    boolean | undefined,
  ]
  suggestion: [{ profileId: ID; query: string; engine: SearchEngine }, SearchSuggestion[]]
  downloadPage: [import('./downloads').DownloadQuery, import('./downloads').DownloadPage]
  downloadMenu: [ID, void]
  reconnectDownloads: [import('./arcSwitch').DownloadChoice, import('./arcSwitch').DownloadResult]
  download: [{ id: ID; op: DownloadOp; trayOrder?: number }, void]
  revertDownloadName: [ID, boolean]
  recentFolder: [import('./downloads').FolderRequest, import('./downloads').FolderResult]
  downloadIcon: [ID, import('./downloads').DownloadFile | undefined]
  previewDownload: [
    { id: ID; profileId: ID; open?: boolean },
    { mime: string; data: Uint8Array<ArrayBuffer> } | undefined,
  ]
  downloadImages: [
    { profileId: ID; ids: ID[]; namesOnly?: boolean },
    { id: ID; image?: string; thumbnail?: boolean; modified?: number }[],
  ]
  permission: [{ id: ID; allow: boolean; save: boolean }, void]
  deviceChoice: [import('./devices').DeviceAnswer, void]
  forgetDevices: [{ profileId: ID; origin: string }, void]
  import: [undefined, ImportFile | null]
  importSettings: [{ ticket: string; selected: ArcSwitch[] }, number]
  cancelSettingsImport: [string, void]
  importChoices: [{ ticket: ID; targets: (ID | null)[] }, number]
  cancelChoiceImport: [ID, void]
  importArchive: [
    { ticket: ID; targets: (ID | null)[] },
    { added: number; folders?: number; duplicate: number; overflow: number },
  ]
  cancelArchiveImport: [ID, void]
  chooseHistory: [ID, import('./historyImport').HistorySelection]
  spelling: [import('./spelling').SpellingAction, import('./spelling').SpellingResult]
  switchBookmarkSites: [
    { ticket: ID; profileId: ID; revision?: number },
    { revision: number; sites?: string[] } | undefined,
  ]
  extensionSwitchSource: [{ profileId: ID; id: string }, { ticket: ID; name: string } | undefined]
  switchArc: [import('./arcSwitch').SwitchRequest, import('./arcSwitch').SwitchResult]
  importHistory: [{ ticket: ID; profileId: ID }, import('./historyImport').HistoryImported]
  cancelHistoryImport: [ID, void]
  openEasels: [undefined, import('./easelArchive').EaselInput | null]
  easelPicture: [{ doc: ID; ref: string }, Uint8Array | null]
  cardPrint: [{ op: 'get' } | { op: 'set'; image: string | null }, string | null]
  saveFile: [{ name: string; data: string | Uint8Array }, boolean]
  copyPortrait: [Uint8Array, void]
  capture: [{ image: string; name: string; copy: boolean; store: boolean; autoProfile?: ID }, ID]
  libraryMedia: [import('./libraryMedia').MediaRequest, import('./libraryMedia').LibraryMedia]
  media: [
    {
      id: ID
      op: 'copy' | 'open' | 'viewer' | 'show' | 'save' | 'remove' | 'drag' | 'message' | 'airdrop'
      trayOrder?: number
    },
    void,
  ]
  siteRestrictions: [{ profileId: ID; origin: string }, import('./extensionContent').ContentOwners]
  keywordInput: [import('./extensionOmnibox').KeywordInput, boolean]
  extensions: [
    {
      profileId: ID
      op:
        | 'list'
        | 'activeBlockers'
        | 'suggestionBlockers'
        | 'add'
        | 'remove'
        | 'open'
        | 'options'
        | 'setupOptions'
        | 'enable'
        | 'disable'
        | 'reload'
        | 'reveal'
        | 'commandScope'
        | 'grantSearch'
        | 'revokeSearch'
        | 'replaceSearch'
        | 'revokeOptional'
        | 'grantHistory'
        | 'revokeHistory'
        | 'grantPrivacy'
        | 'grantRtcPrivacy'
        | 'grantFillPrivacy'
        | 'grantTranslationPrivacy'
        | 'grantReferrerPrivacy'
        | 'grantDoNotTrackPrivacy'
        | 'revokePrivacy'
        | 'grantFontSettings'
        | 'revokeFontSettings'
        | 'grantSiteRules'
        | 'revokeSiteRules'
        | 'grantReadingList'
        | 'revokeReadingList'
        | 'grantReadingEdits'
        | 'revokeReadingEdits'
        | 'grantBookmarks'
        | 'grantBookmarkEdits'
        | 'revokeBookmarkEdits'
        | 'revokeBookmarks'
        | 'grantNotifications'
        | 'revokeNotifications'
        | 'grantTopSites'
        | 'revokeTopSites'
        | 'grantSessions'
        | 'revokeSessions'
        | 'enableUpdates'
        | 'disableUpdates'
        | 'checkUpdate'
        | 'update'
      manager?: boolean
      permission?: string
      scope?: { name: string; stroke: string; global: boolean }
      replacement?: { value: string; template?: string; expectedProvider: string }
      id?: ID
      popup?: string
      tabId?: number
    },
    ExtensionInfo[],
  ]
  packSource: [{ kind: 'root' | 'key' }, { label: string; ticket: string } | null]
  packExtension: [{ root: string; key?: string }, { path: string; pem?: string } | null]
  extensionPanel: [import('./extensionPanel').ExtensionPanelRequest, boolean]
  extensionMenu: [
    { profileId: ID; id: ID; tabId?: number },
    'pin' | 'manage' | 'permissions' | 'help' | 'store' | 'panel' | null,
  ]
  extensionViews: [{ profileId: ID; inspect?: Pick<ExtensionView, 'id' | 'key'> }, ExtensionView[]]
  extensionSize: [{ profileId: ID; id: ID }, number]
  tasks: [import('./tasks').TaskAction, import('./tasks').TaskUpdate]
  showTasks: [undefined, void]
  saveDialogFolder: [{ profileId: ID; choose?: boolean }, string | undefined]
  chooseDownloadPath: [{ profileId: ID; reset?: boolean }, string | undefined]
  downloadPath: [ID | undefined, string]
  openDownloads: [ID | undefined, void]
  captureKeys: [boolean, void]
  globalLittle: [boolean, boolean]
  defaultBrowser: [undefined, boolean]
  systemAccessibility: ['captions' | 'trackpad', void]
  deleteProfile: [ID, boolean]
  instantLinks: [
    { ticket: ID; spaceId: ID; profileId: ID; query: string },
    import('./instantLinks').InstantResults | undefined,
  ]
  stopInstant: [ID, void]
  hoverSummary: [{ id: string; guestId: number; url: string }, import('./hoverCard').HoverAnswer]
  stopPreview: [string, void]
  copyPreview: [{ text: string } | { image: string }, boolean]
  suggestTopics: [ID, import('./todayGroups').Assignment[]]
  suggestPin: [ID, import('./tidy').PinNames | undefined]
  translationOffers: [ID, boolean]
  translationPack: [{ from: string; to: string }, import('./languages').TranslationPack]
  switchFilters: [{ ticket: string; install?: string }, string[]]
  filterStorage: [{ op: 'list' } | { op: 'install' | 'remove'; id: string }, Record<string, number>]
  translationStorage: [{ clear?: boolean }, number]
  firstPaint: ['mounted' | 'painted', void]
  endDim: [undefined, void]
  windowMaterial: [boolean, void]
  trafficLights: [{ visible: boolean; lightInk: boolean; intro: boolean; library: boolean }, void]
  setTitle: [string, void]
}

export interface Events {
  littleWindowsChanged: boolean
  boostPanel: import('./boostPanel').BoostPanelEvent
  themePanel: import('./themePanel').ThemePanelEvent
  aboutLink: 'project' | 'credits' | 'acknowledgements'
  sidebarSync: import('./sidebarSync').SyncStatus
  buildNotice: BuildNotice | undefined
  archiveEducation: { profileId: ID; hours: number }
  launchGlow: undefined
  cookieControlsChanged: CookieControls
  graphicsControlsChanged: GraphicsControls
  resolverChanged: import('./dns').ResolverChoice
  sheet: SheetRequest
  sheetClosed: string
  sidebarRestored: Snapshot & { owner: boolean }
  castRequest: import('./cast').CastQuestion
  castDevices: import('./cast').CastDevices
  castDismiss: string
  displayRequest: ScreenQuestion
  displayDismiss: string
  sharing: Presentation[]
  script: { ticket: string; action: ScriptAction }
  sidebarInput: { type: 'wheel' | 'button'; x: number; y: number; time: number; amount: number }
  edgePoint: { x: number; y: number }
  extensionPanel: import('./extensionPanel').PanelHeading | null
  extensionAction: { id: ID; profileId: ID; pageId?: ID; guestId?: number }
  keywordUpdate: import('./extensionOmnibox').KeywordUpdate
  extensionViewsChanged: ID
  extensionsChanged: ID
  extensionDismissed: number
  extensionRestore: { key: string; profileId: ID; entryId: ID; when: number; pages: string[] }
  discardTab: { key: string; guestId: number; pageId: ID; profileId: ID; url: string }
  extensionTab: {
    key: string
    pageId?: ID
    profileId: ID
    url: string
    active: boolean
    pinned: boolean
    index?: number
    duplicate?: number
    replaceExtension?: number
    openerTabId?: number
    split?: import('./extensionSplits').SplitEdit
    optionsTitle?: string
  }
  yieldPage: { id: ID; profileId: ID }
  nativePage: import('./nativePage').PageUpdate
  guestReady: {
    pageId: ID
    profileId: ID
    id: number
    fileURL?: string | null
    tabZoom?: import('./extensionZoom').TabZoom
    autoDiscardable?: boolean
  }
  tabRetention: { id: number; autoDiscardable: boolean }
  clearTabZoom: { id: number; owner: string }
  guestPopups: { pageId: ID; id: number; count: number }
  guestAudio: { pageId: ID; id: number; audible: boolean }
  selectGuest: number
  showPlayerTab: number
  notificationClicked: number
  closeGuest: number
  extensionTabState: { id: number; key: string } & TabChange
  childClosed: number
  switchProgress: import('./arcSwitch').SwitchProgress
  switchReady: {
    activity: import('./tabActivity').TabActivity[]
    report: import('./arcSwitch').SwitchReport
    downloads: Download[]
    window?: import('./arcSwitch').SwitchWindow
  }
  historyImportProgress: import('./historyImport').HistoryProgress
  searchOffersChanged: ID
  historyChanged: ID
  pullCreated: { guestId: number; profileId: ID; url: string }
  visitRecorded: ID
  bookmarksChanged: { profileId: ID; revision: number }
  readingListChanged: { profileId: ID; revision: number }
  patch: { revision: number; patches: Patch[] }
  littleTarget: ID
  muteTabs: { profileId: ID; mute: boolean }
  draggedTabs: TabHover | null
  arrivedTabs: {
    focus?: ID
    live: ID[]
    profileId: ID
    spaceId?: ID
    group?: { id: ID; collapsed: boolean }
  }
  command: string
  previewState: import('./easelEmbed').PreviewEvent
  liveImage: import('./capture').LiveUpdate
  link: LinkMessage
  permission: PermissionRequest
  permissionClosed: ID
  recentFolderChanged: ID
  translationModelsCleared: undefined
  libraryMediaChanged: undefined
  download: Download
  downloadCheck: import('./arcSwitch').DownloadCheck
  downloadLinks: Download[]
  downloadRenamed: { id: ID; profileId: ID; original: string; name: string }
  downloadNavigation: { pageId: ID; guestId: number }
  quietDownloadsChanged: ID[]
  downloadStarted: { id: ID; profileId: ID; point?: MenuPosition }
  removeDownload: string | string[]
  fullscreen: { active: boolean; remind: boolean }
  playerEntered: { guestId: number; priorFullscreen: boolean }
  maxDisabledByPolicy: boolean
  appearance: Pick<Bootstrap, 'dark' | 'systemDark' | 'accent' | 'legacyScrollers' | 'macOSMajor'>
  performanceNotice: import('./backgroundCPU').PerformanceNotice
  toast: string
  playbackBlocked: { guestId: number; pageId: ID }
  historyTravel: number | null
  scrollPhase: 'begin' | 'end' | 'cancel' | 'momentum' | 'stop'
  swipe: { direction: 'left' | 'right'; x: number; y: number }
  focus: boolean
  pageKey: {
    guestId: number
    cmd: string
    stroke: string
    handled: boolean
    released?: boolean
    offerId?: number
  }
  stayedOnPage: { id: number; pageId: ID; url: string; title: string }
  webviewEntered: undefined
  linkPoint: { id: number; x: number; y: number }
  linkKeys: import('./linkPreview').LinkKeys
  shortcutPress: string
  shortcutRelease: string
  cancelSwitcher: undefined
  dismissCommandBar: number
  context:
    | { id: number; link: string; action: 'quote' }
    | { id: number; link: string; action: 'translate'; target: string }
    | { id: number; link: string; action: 'translateSelection'; text: string; target: string }
    | {
        id: number
        link: string
        action: 'captureImage'
        box: { x: number; y: number; width: number; height: number }
      }
}

export interface ArcBridge {
  openDroppedFiles(files: File[], sidebarProfile?: string): Promise<{ url: string; title: string }[]>
  findInPage(request: import('./nativePage').PageFind): number
  watchExtensionActions(
    profileId: ID,
    listener: (entries: import('./extensionActions').ExtensionAction[]) => void,
  ): () => void
  runExtension(
    profileId: ID,
    id: ID,
    guestId: number,
    anchor?: import('./extensionActions').Rect,
  ): Promise<void>
  request<K extends keyof Requests>(name: K, args: Requests[K][0]): Promise<Requests[K][1]>
  on<K extends keyof Events>(name: K, listener: (data: Events[K]) => void): () => void
  commit(
    revision: number,
    patches: Patch[],
    moved?: import('./extensionMove').MovedRows,
    folded?: WindowLayout['foldedGroups'] | null,
  ): Snapshot | null
}

declare global {
  interface Window {
    arc: ArcBridge
  }
}
