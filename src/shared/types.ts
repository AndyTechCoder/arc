// Only serializable, durable data lives here. Chromium processes, hover state and
// navigation controls belong to the individual window, never to the sidebar file.
export type ID = string
export type Appearance = 'auto' | 'light' | 'dark'
export type Mode = 'browser' | 'blank' | 'incognito' | 'little' | 'settings'
export type Axis = 'horizontal' | 'vertical'
// Components of an extended-sRGB color. Display P3 can use negative
// components and components greater than one in this coordinate system.
export type RGB = [number, number, number]
export type ThemeTone = 'shadedDark' | 'shaded' | 'midTone' | 'tintedLight' | 'darkHover' | 'lightHover'
export type ThemeFill = {
  wheel?: 'opposite' | 'analogous'
  colors: string[]
  extended?: RGB[]
  angle: number
  intensity: number
  grain: number
  overlay?: 'grain' | 'sand' | 'denim' | 'tweed'
  // Basic colors use the saved alpha directly, outside the blended slider curve.
  basicColor?: true
  material?: Appearance
  contentAppearance?: 'light' | 'dark'
  vibrant?: boolean
  accent: string
}
export type Theme = ThemeFill & {
  appearance: Appearance
  darkFill?: ThemeFill
  semantic?: Partial<Record<'light' | 'dark', import('./gamut').SemanticPalette>>
  palette?: {
    shadedDark: string
    shaded: string
    midTone: string
    tintedLight: string
    darkHover?: string
    lightHover?: string
    extended?: Partial<Record<ThemeTone, RGB>>
  }
}

export type Bookmark = {
  url: string
  title: string
  favicon?: string
}

export type PaneLabel = { name?: string; icon?: string }
export interface Page extends Bookmark {
  id: ID
  // A Split View and its individual sidebar items can each be renamed.
  // Keep the child label separate from the page title and pinned address.
  pane?: PaneLabel
  // Local page ID only. A link can outlive a Split View or move with a
  // pane, independently of the current sidebar row.
  referrerPageId?: ID
  toolbarColor?: string
  // Navigating a pinned tab never overwrites its original destination.
  home?: Bookmark
  muted?: boolean
  zoom?: number
  developer?: boolean
}

interface Item {
  id: ID
  icon?: string
}

export interface PullRequest {
  url: string
  title: string
  author: string
  repo: string
  number: number
  updated: number
  comments: number
  draft: boolean
  review: boolean
}
// A saved card is local to the original pin. It does not give a new
// feed permission to close, reorder or update an imported tab.
export interface SavedPull extends Omit<PullRequest, 'comments'> {
  profileId: ID
  folderId: ID
  state: 'open' | 'draft' | 'closed' | 'merged'
  mine: boolean
  decision?: 'approved' | 'changesRequested' | 'commented'
  myDecision?: 'approved' | 'changesRequested' | 'commented'
  unresolved?: true
  stackSize?: number
  stats?: { additions: number; deletions: number; files: number }
  checks?: { passed: number; waiting: number; failed: number; failures: string[] }
  conflicts?: true
}

export interface GitHubFilters {
  authors: boolean
  reviews: boolean
  teamReviews: boolean
}
export interface GitHubFeed {
  login: string
  repo?: string
  authors: boolean
  reviews: boolean
  teamReviews?: boolean
  team?: string
}
export interface TodayGroup {
  id: ID
  title: string
  color?: chrome.tabGroups.ColorEnum
  unnamed?: true
}
export interface Tab extends Item {
  todayGroup?: TodayGroup
  pull?: PullRequest & { managedBy: ID }
  // Arc marked this exact link as a live item. A connected folder can
  // show matching public status without taking ownership of the pin.
  originalPull?: { profileId: ID; folderId: ID; url: string }
  savedPull?: SavedPull
  calendar?: import('./calendar').CalendarOptions
  kind: 'tab'
  name?: string
  pages: Page[]
  activePage: ID
  referrerId?: ID
  // A link opened behind the current page that has never been shown.
  unread?: boolean
  axis: Axis
  weights: number[]
  lastActive: number
  // Local only. Updating an idle copy starts a fresh archive interval
  // without moving it to the top of the recent-tab switcher.
  receivedAt?: number
  restoredFrom?: ID
  sleeping?: boolean
}

export interface Folder extends Item {
  kind: 'folder'
  github?: GitHubFeed
  pendingGitHub?: true
  pendingFilters?: GitHubFilters
  hiddenRepositories?: string[]
  hiddenPulls?: string[]
  filteredPulls?: { index: number; pull: PullRequest }[]
  name: string
  open: boolean
  children: ID[]
}

export type SidebarItem = Tab | Folder
export type Zone = 'favorites' | 'pinned' | 'today'
export interface Position {
  spaceId: ID
  zone: Zone
  groupId?: ID
  folderId?: ID
  index?: number
}

export interface Space {
  id: ID
  // Local provenance for matching a later StorableLinkRouting.json import.
  arcSpaceId?: string
  // Distinguish the generated “Space 1” from an explicitly chosen name.
  automaticName?: boolean
  name: string
  icon: string
  profileId: ID
  theme: Theme
  pinned: ID[]
  today: ID[]
  collapsed: boolean
  activeId: ID | null
  previousGitHub?: {
    profileId: ID
    name: string
    feed: GitHubFeed
    hiddenRepositories?: string[]
    hiddenPulls?: string[]
  }
}

export type SearchEngine =
  'Google' | 'DuckDuckGo' | 'Bing' | 'Ecosia' | 'Kagi' | 'Perplexity' | 'Brave' | 'Yahoo'
export interface ExtensionSearch {
  id: ID
  extensionName: string
  name: string
  template: string
}
export interface SiteSearch {
  id: ID
  inactive?: boolean
  name: string
  keyword: string
  template: string
}

export type Grant = 'allow' | 'deny'
export interface SitePreferences {
  handlers?: import('./protocolHandlers').WebHandler[]
  permissions?: Record<string, Grant>
  permissionChanges?: Record<string, number>
  permissionVisits?: Record<string, number | 'keep'>
  removedPermissions?: { keys: string[]; until: number }
  zoom?: number
  blockAds?: boolean
  // Read only for workspaces saved before host-scoped Developer Mode.
  developer?: boolean
  pictureInPicture?: boolean
  picturePausedUntil?: number
  muted?: boolean
}

export type ArcMediaTime = { startMs: number; endMs?: number }

export interface ArcDocumentLink {
  mediaTime?: ArcMediaTime
  type: 'easel' | 'note' | 'file'
  pdfPage?: number
  source?: string
  title: string
}

export interface Profile {
  pendingDocuments?: Record<ID, ArcDocumentLink>
  id: ID
  name: string
  icon: string
  profileColor?: import('./profileColor').ProfileColor
  avatarIndex?: number
  avatarColors?: { fill: string; stroke: string }
  favorites: ID[]
  dismissedFavorites?: boolean
  badgingDisabledHosts?: string[]
  archiveHours: number
  engine: SearchEngine
  engineAliases?: Partial<Record<SearchEngine, { name: string; keyword: string } | null>>
  defaultSearchId?: ID
  // Keep the user's own choice underneath an approved extension override.
  extensionSearch?: ExtensionSearch
  sites: Record<string, SitePreferences>
  removeUnusedPermissions?: boolean
  defaultZoom?: number
  pageFonts?: import('./pageFonts').PageFonts
  activeSites?: string[]
  webLanguages?: string[]
  defaultEncoding?: import('./pageDefaults').FallbackEncoding
  disableWebGL?: boolean
  spellcheck?: boolean
  caretBrowsing?: boolean
  skipCaretPrompt?: boolean
  focusHighlight?: boolean
  tabsToLinks?: boolean
  splitViewDragAndDrop?: boolean
  sidePanelRight?: boolean
  translation?: import('./languages').TranslationRules
  httpsFirst?: 'balanced' | 'strict'
  httpsPrivate?: boolean
  requestPresentation?: import('./requestPresentation').RequestPresentation
  blockedPermissions?: string[]
  blockedSitePatterns?: import('./sitePatterns').PatternBlocks
  timedSiteBlocks?: import('./sitePatterns').TimedSiteBlocks
  allowPopups?: boolean
  ignoreCacheHosts?: string[]
  developerHosts?: Record<string, boolean>
  searches: SiteSearch[]
  siteSearchSpace?: boolean
  pinnedExtensions?: ID[]
  extensionDeveloperMode?: boolean
  useExtensionBlocker?: string
  dismissedBlockers?: string
  pinNewExtensions?: boolean
  extensionShortcuts?: Record<string, string>
  // Inert reminders. Only explicit, local confirmation can enable a global command.
  importedGlobalShortcuts?: Record<string, string>
  suggest?: boolean
  dataTimePeriod?: import('./browsingData').TimePeriod
  askDownload?: boolean
  blockProtocolHandlers?: boolean
  downloadPDFs?: boolean
  hyperlinkAuditing?: boolean
  referrers?: boolean
  rtcPolicy?: import('./rtcPolicy').RtcPolicy
  doNotTrack?: boolean
  globalPrivacyControl?: boolean
  preloadPages?: 'off' | 'standard' | 'extended'
  disabledFill?: import('./savedData').ManagerSection[]
  fillBlocks?: import('./fillBlocks').FillBlocks
  jsonDisplay?: import('./jsonDocument').JsonDisplay
  noteProvider?: 'Confluence Page' | 'Google Doc' | 'Notion Page' | 'Word Doc'
}

export interface ArchiveEntry {
  id: ID
  when: number
  profileId: ID
  from: Position
  tab: Tab
  // Original child order while an imported folder is being reopened one row at a time.
  folderOrder?: number
  reason: 'closed' | 'auto' | 'cleared' | 'peek' | 'little' | 'removed'
}

// A closed folder is a position and a label. Its pages remain ordinary
// Archive rows, so deleting a page cannot leave a hidden copy in a tree.
export interface ArchiveFolder {
  id: ID
  profileId: ID
  from: Position
  when: number
  reason: 'closed' | 'auto' | 'cleared'
  name: string
  icon?: string
  open: boolean
}

export interface Route {
  id: ID
  match: 'contains' | 'equals' | 'host' | 'startsWith' | 'endsWith'
  pattern: string
  target: ID | 'little' | 'current'
  // When set, target names the Space whose Profile Little Arc should use.
  inLittleArc?: true
  // Direct Arc Profile destinations use 'current' or 'little', independently of Space ownership.
  profileId?: ID
}

export interface Preferences {
  sidebarWidth: number
  sidebarHintSeen?: boolean
  showSingleSpaceHeader?: boolean
  sidebarHidden: boolean
  toolbar: boolean
  fullURL: boolean
  sharedQuotes: boolean
  shareTheme: boolean
  translateTarget: string
  translateNeverHosts: string[]
  appearance: Appearance
  peek: boolean
  shiftPeek: boolean
  littleArc: boolean
  globalLittle: boolean
  optionLittle: boolean
  autoCheckUpdates: boolean
  warnBeforeQuit: boolean
  warnBeforeProfileMove: boolean
  folderPreview: boolean
  recentPreview: boolean
  themePresetPage: number
  extensionPanelWidth?: number
  gmailPreview: boolean
  googleCalendarPreview: boolean
  notionCalendarPreview: boolean
  outlookCalendarPreview: boolean
  outlookMailPreview: boolean
  haptics: boolean
  dragFromTop: boolean
  accountName: string
  memberNickname?: string
  memberArt?: number
  memberDesign?: import('./cardDesign').CardDesign
  memberSince?: string
  icon: number
  priorities: Record<string, 'web' | 'both' | 'browser'>
  defaultSpace?: ID
  defaultLittleSpace?: ID
  defaultRouteProfile?: ID
  littleArchiveHours: number
  captureHintSeen: boolean
  portrait: { mode: 'site' | 'color' | 'theme' | 'wallpaper'; value: number; watermark: boolean }
  routes: Route[]
  pictureInPicture: boolean
  pictureOnAppSwitch: boolean
  videoPosition?: import('./arcPicture').ArcPicturePosition
  documentPosition?: import('./arcPicture').ArcPicturePosition
  blockAds: boolean
  blockTrackers: boolean
  blockCookieBanners: boolean
  filterLists?: Record<string, boolean>
  filterRevision?: number
  boosts: boolean
  animations: boolean
  // A false value limits the light sweep to the first start after an update.
  launchShimmer?: boolean
  sounds: boolean
  suggest: boolean
  maxAutoOptIn: boolean
  tidyTabs: boolean
  tidyTitles: boolean
  tidyDownloads: boolean
  hoverCards: boolean
  instantLinks: boolean
  chatGPT: boolean
  suggestionsNoticeDismissed?: boolean
  includeFavorites: boolean
  ninthItem: boolean
  captureGesture: boolean
  saveCaptureToLibrary: boolean
  offerGitHubFolder: boolean
  offerPasteAndGo: boolean
  shortcuts: Record<string, string>
  askDownload: boolean
  restoreTabs: boolean
  devLocalhost: boolean
  spellcheck: boolean
  clipboardConfirmations: boolean
  performanceAlerts: boolean
  freezeBackgroundTabs: boolean
  inactiveTabAppearance: boolean
  sleepMinutes: number
  memorySaver?: import('./memorySaver').MemorySaver
  energySaver: boolean
  saveWhenUnplugged: boolean
}

// The text includes an AppKit object replacement character at location.
// Only an embedded, bounded PNG payload can occupy this position.
export type NoteImage = { location: number; png: string; alt?: string }

export type Note = {
  id: ID
  type: 'note'
  title: string
  body: string
  // When present, the body holds literal text with AppKit-style UTF-16 ranges.
  formats?: EaselFormat[]
  images?: NoteImage[]
  updated: number
  profileId: ID
}

export type EaselPalette = 'vibrant' | 'chill'
export type Shade =
  | 'black'
  | 'white'
  | 'gray'
  | 'lightGreen'
  | 'darkGreen'
  | 'yellow'
  | 'pink'
  | 'red'
  | 'lightBlue'
  | 'darkBlue'
  | 'purple'
export type EaselFace = 'clean' | 'hip' | 'fancy' | 'mono'
export type EaselStyle = 'body' | 'h2' | 'h1' | 'h0' | 'ultra'
export interface EaselFormat {
  type:
    | 'h1'
    | 'h2'
    | 'h3'
    | 'orderedList'
    | 'unorderedList'
    | 'bold'
    | 'italic'
    | 'underline'
    | 'strikethrough'
    | 'link'
  location: number
  length: number
  level?: number
  url?: string
}
export type EaselObject = {
  id: ID
  kind: 'text' | 'sticky' | 'rectangle' | 'ellipse' | 'pen' | 'image' | 'link' | 'arrow'
  x: number
  y: number
  width: number
  height: number
  color: string
  text?: string
  formats?: EaselFormat[]
  embed?: { type: 'browser' } | { type: 'video'; url: string; size?: { width: number; height: number } }
  href?: string
  points?: number[][]
  fontSize?: number
  shade?: Shade
  face?: EaselFace
  style?: EaselStyle
  alt?: string
  description?: string
  image?: string
  favicon?: string
  source?: {
    url: string
    title: string
    rect?: { x: number; y: number; width: number; height: number }
    viewport?: { width: number; height: number }
    scroll?: { x: number; y: number }
  }
}

export type Easel = {
  arcSource?: string
  created?: number
  wasShared?: boolean
  id: ID
  type: 'easel'
  title: string
  objects: EaselObject[]
  palette?: EaselPalette
  guides?: boolean
  thumbnail?: ID
  titleFrame?: Pick<EaselObject, 'x' | 'y' | 'width' | 'height' | 'style' | 'face'> | null
  updated: number
  profileId: ID
}

export interface Boost {
  id: ID
  sharedBy?: string
  profileId: ID
  host: string
  name: string
  enabled: boolean
  hue: number
  strength?: number
  darkOffset?: number
  // A dormant import is text for review, never a site grant.
  scriptDraft?: { host: string; text: string }
  styleDraft?: { host: string; text: string }
  cssOrigin?: string
  jsOrigin?: string
  saturation: number
  brightness: number
  contrast: number
  invert: boolean
  font: string
  size: number
  // A later manual zoom wins on this hostname until Size changes.
  zoomOverrides?: string[]
  case: 'none' | 'lowercase' | 'uppercase' | 'capitalize'
  hidden: string[]
  css: string
  js: string
  jsEnabled: boolean
}

export interface MediaItem {
  layout?: import('./capture').CaptureLayout
  id: ID
  name: string
  url: string
  created: number
  profileId: ID
}

export interface Workspace {
  schema: 1
  onboarded: boolean
  profiles: Profile[]
  spaces: Space[]
  lastSpaceId: ID
  items: Record<ID, SidebarItem>
  // Runtime only. Folded into each tab's lastActive on save.
  tabTimes?: Record<ID, number>
  archive: ArchiveEntry[]
  archiveFolders?: ArchiveFolder[]
  archiveCapacity?: number
  settings: Preferences
  docs: Record<ID, Note | Easel>
  boosts: Boost[]
  media: MediaItem[]
}

export interface HistoryEntry extends Bookmark {
  lastVisit: number
  visits: number
  // Only requested for the Command Bar. Unclassified visits are links.
  typedCount?: number
  siteEngagement?: number
}

export interface Download {
  // Present only on new Chromium transfers. Imported history, saved
  // documents and generated files have no extension-facing download.
  mime?: string
  requestedBy?: { id: string; name: string }
  finished?: number
  // Bind file operations to the version that actually finished downloading.
  fileVersion?: string
  openWhenDone?: true
  // Released for this one transfer after an insecure connection warning.
  insecure?: true
  // A record from a former browser has no local file capability until
  // the user selects a local file or reviews matches in a chosen folder.
  imported?: true
  arcDownload?: {
    sha256?: string
    completed?: number
    // A filename from Arc's rename record. Never a path or a grant.
    renameHint?: string
    // Only while linked to a renamed file, for search and disconnect.
    originalName?: string
    linked?: true
  }
  id: ID
  profileId: ID
  name: string
  source: string
  bytes: number
  bytesPerSecond?: number
  size: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'paused' | 'blocked'
  started: number
  path: string
}
