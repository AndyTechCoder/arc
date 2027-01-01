import type { ArcSiteLimits } from './extensionCompatibility'
import type { Appearance, ID, Theme, ArcMediaTime } from './types'

export interface DownloadReview {
  stage: 'review'
  ticket: ID
  profileId: ID
  folder: string
  subfolders?: number
  files: {
    id: ID
    name: string
    originalName?: string
    subfolder?: string
    bytes: number
    verified: boolean
  }[]
}
export type DownloadCheck =
  | { profileId: ID; folders: number }
  | { profileId: ID; current: number; total: number; percent?: number }
export type DownloadChoice =
  | { op: 'choose'; profileId: ID; subfolders?: boolean }
  | { op: 'cancel'; profileId: ID }
  | { op: 'link'; profileId: ID; ticket: ID; ids: ID[]; setDefault?: boolean }
export type DownloadResult =
  | DownloadReview
  | { stage: 'limit' }
  | { stage: 'done'; linked: number; remaining: number; defaultSet?: boolean }
  | null

export const switchCategories = [
  [
    'bookmarks',
    'Bookmarks',
    'Keep links and folders, including empty folders, in each Profile’s bookmark manager.',
  ],
  [
    'readingList',
    'Reading List',
    'Keep saved webpages, titles, dates and read status in each Profile. Pages stay closed.',
  ],
  [
    'history',
    'Browsing history',
    'Visits, dates, page titles and local address suggestions, including site scores.',
  ],
  [
    'navigation',
    'Back and Forward',
    'Restore linked visits for matching tabs. Page contents and forms stay behind.',
  ],
  ['archive', 'Archived tabs', 'Keep the dates you closed tabs, splits and folders.'],
  [
    'littlePages',
    'Little Arc windows',
    'Save the last page of each matched window in its Profile’s archive. Reopen pages individually from the Library.',
  ],
  [
    'blankWindows',
    'Blank Windows',
    'Open temporary windows with their own tabs. Move the tabs to a Space to keep them before closing the window.',
  ],
  ['commands', 'Command Bar choices', 'Addresses previously picked in the same Profile.'],
  [
    'actionUsage',
    'Command Bar actions',
    'Remember how often and when you ran recognized commands in this Profile. No actions run during the switch.',
  ],
  ['switches', 'Recent tab switches', 'Keep the order and recent use of matching tabs in each Profile.'],
  [
    'downloads',
    'Download history',
    'File details and source links. Reconnect originals after switching.',
  ],
  ['icons', 'Website icons', 'Saved icons from Arc, with no background requests.'],
  [
    'profile',
    'Profile preferences',
    'Avatar, search, downloads, languages, fonts, zoom, site restrictions and archive intervals.',
  ],
  ['layout', 'Window and Sidebar', 'Sidebar width, visibility, expanded folders and the last Space.'],
  [
    'routes',
    'Air Traffic Control',
    'Add matching rules before local rules and use Arc’s default destination.',
  ],
  [
    'preferences',
    'Arc preferences',
    'Apply supported switches for Peek, Little Arc and related behavior.',
  ],
  [
    'pulls',
    'Saved pull request previews',
    'Show authors, status and checks on matching GitHub Live Folder pins. Reconnect separately to refresh.',
  ],
  [
    'calendars',
    'Live Calendar settings',
    'Keep hover previews, countdowns and meeting link timing on matching pins. This leaves service access unchanged.',
  ],
  [
    'card',
    'Membership card',
    'Use this design and title on your local card. Your display name stays unchanged.',
  ],
  [
    'cardDate',
    'Date on your card',
    'Check this local sign-up date against your Arc card. It will appear on copies you share.',
  ],
  [
    'previews',
    'Mail and calendar previews',
    'Restore these settings across Profiles. Hovering can contact the service and show messages or meetings after sign-in.',
  ],
  ['shortcuts', 'Keyboard shortcuts', 'Apply supported custom key combinations and priorities.'],
  ['boosts', 'Boosts', 'Bring over local visual designs. Review before turning one on.'],
  [
    'boostCSS',
    'Boost CSS drafts',
    'Keep custom style sheets that need review. Choose each one and approve it in the Boost editor before it can change a site.',
  ],
  [
    'boostScripts',
    'Boost JavaScript drafts',
    'Choose scripts you recognize. Each copy stays off until you review the code and approve a site in the Boost editor.',
  ],
  [
    'notes',
    'Local Notes',
    'Copy text, links, embedded pictures and supported styles from Arc’s document folder.',
  ],
  ['media', 'Captures', 'Available local screenshots go to the Library.'],
  [
    'extensions',
    'Extensions',
    'Save an install list with the original order, pins and notification mutes. Review access before installation.',
  ],
  [
    'pinNewExtensions',
    'Pin new extensions to Toolbar',
    'Keep automatic pinning on for future installs in the Profiles that used it.',
  ],
  [
    'jsonFormatter',
    'JSON Formatter in Developer Mode',
    'Use the saved display setting with the built-in formatter. No extension will be installed.',
  ],
  [
    'extensionDeveloperMode',
    'Developer mode in Manage Extensions',
    'Restore the Load unpacked, Pack extension and Update buttons. No extension will be installed or enabled.',
  ],
  [
    'extensionKeys',
    'Extension shortcuts',
    'Keep local Mac shortcuts and cleared keys for reinstalled extensions. Browser shortcuts take priority.',
  ],
  [
    'globalKeyHints',
    'Global shortcut reminders',
    'Show keys you used in other apps under Manage Extensions → Keyboard shortcuts. You choose which keys to enable.',
  ],
] as const
export type SwitchCategory = (typeof switchCategories)[number][0]
export type SwitchCounts = Partial<Record<SwitchCategory, number>>
export interface SwitchSpace {
  id: ID
  name: string
  icon: string
  theme?: Theme
  pins: number
  folders: number
  splits: number
  today: number
}
export type SwitchCookieReview = 'third-party' | 'rules' | 'both'

export interface SwitchContentRule {
  id: ID
  origin: string
  key: 'javascript' | 'images' | 'sound' | 'popups' | 'background-sync'
}

// A review row has no search terms, template, title, query string or path.
export interface SwitchSearchShortcut {
  id: ID
  origin: string
  keyword?: string
  fixed?: true
  inactive?: true
  defaultCandidate?: true
}

export interface SwitchProfile {
  jsonFormatter?: import('./jsonDocument').JsonDisplay
  preloadPages?: 'standard' | 'extended'
  rtcPolicy?: import('./rtcPolicy').RtcPolicy
  searchShortcuts?: SwitchSearchShortcut[]
  contentRules?: SwitchContentRule[]
  bookmarkBackup?: 'missing' | 'unreadable'
  icon?: string
  profileColor?: import('./profileColor').ProfileColor
  avatarIndex?: number
  avatarColors?: { fill: string; stroke: string }
  littleSites?: string[]
  cookieReview?: SwitchCookieReview
  id: ID
  searchOrigin?: string
  archiveHours?: number
  downloadFolder?: string
  saveFolder?: string
  saveFormat?: import('./pageFormats').PageFormat
  name: string
  directory: string
  favorites: number
  localFiles?: number
  easels?: number
  notes?: number
  spaces: SwitchSpace[]
  counts: SwitchCounts
  history?: { first: number; last: number }
  archiveIcons?: number
  littleIcons?: number
  blankIcons?: number
  blankTabs?: number
  littleNavigation?: number
  blankNavigation?: number
  pinVisits?: number
  archiveNotes?: number
  optionalIcons?: { sources: SwitchCategory[]; count: number }[]
  previousProfileId?: ID
}
export interface DatedSwitchFile {
  name: string
  date: string
}
export type SwitchVersionAction = 'sidebar' | 'archiveVersion' | 'windowVersion'
export interface SwitchSidebarVersion {
  name: string
  kind: 'current' | 'dated' | 'markdown'
  // The timestamp comes from the source name, in the source Mac’s local time.
  date?: string
}
export interface SwitchBlockLists {
  ids: string[]
  skipped: number
}
export interface SwitchPreview {
  askLittleProfile?: boolean
  blockLists?: SwitchBlockLists
  blockExceptions?: string[]
  dnsReview?: import('./dns').DNSReview
  graphicsReview?: boolean
  ticket: ID
  profiles: SwitchProfile[]
  recoverable?: SwitchSpace[]
  counts: SwitchCounts
  problems: string[]
  setup: boolean
  settings: string[]
  card?: import('./cardDesign').SwitchedCard
  cardDate?: string
  appearance?: Appearance
  previews?: string[]
  optional?: Omit<import('./arcPreferences').ArcSettingsPreview, 'ticket'>
  shortcuts: string[]
  shortcutRemovals: number
  littleKey?: string
  archiveGroups: {
    index: number
    needsChoice?: true
    label: string
    count: number
    icons?: number
    folders?: number
    documents?: number
  }[]
  markdownSpaces?: (SwitchSpace & { favorites: number })[]
  otherWindows: number
  sidebarSource?: 'backup' | 'markdown' | 'missing' | 'dated'
  windowVersions?: DatedSwitchFile[]
  windowBackup?: DatedSwitchFile & { count: number; focus?: string; width?: number; hidden?: boolean }
  archiveVersions?: DatedSwitchFile[]
  archiveBackup?: DatedSwitchFile
  sidebarVersions?: SwitchSidebarVersion[]
  sidebarFile?: string
  syncEnabled?: boolean
  defaults: SwitchCategory[]
}
export interface SwitchChoice {
  noteExport?: { token: ID; targets: ID[] }
  easels?: import('./switchEasels').BoardChoice
  // New display names only. Keys refer to this scan, never to an existing Profile.
  copyNames?: Record<ID, string>
  recover?: ID[]
  resumePins?: Record<ID, ID[]>
  littleSites?: string[]
  restoreLittlePrompt?: boolean
  ticket: ID
  profiles: ID[]
  categories: SwitchCategory[]
  reopen: boolean
  keepSync?: boolean
  boostTarget?: ID
  // Only ids selected individually from this scan, grouped by source Profile.
  // The empty key denotes designs without a Profile in Arc.
  boostScripts?: Record<ID, ID[]>
  boostCSS?: Record<ID, ID[]>
  captureTarget?: ID | null
  // Opaque choices from this scan, with no site names or grants supplied by the UI.
  contentRules?: ID[]
  defaultSearchProfiles?: ID[]
  preloadProfiles?: ID[]
  pausedSearches?: ID[]
  reviewBlockLists?: boolean
  blockExceptions?: string[]
  reviewDNS?: boolean
  reviewGraphics?: boolean
  reviewCookieProfiles?: ID[]
  optional?: import('./arcPreferences').ArcSwitch[]
  // The exact key shown to the user, never a new shortcut supplied by the UI.
  rebindLittle?: string
  otherWindows?: boolean
  pinBookmarks?: boolean
  bookmarkBackups?: ID[]
  spaceTargets?: (ID | null)[]
  archiveTargets?: (ID | null)[]
}

export function cleanCopyName(name: string) {
  return name
    .replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, '')
    .slice(0, 64)
    .toWellFormed()
}

export function switchCopyName(profile: Pick<SwitchProfile, 'name' | 'id'>, choice: SwitchChoice) {
  return choice.copyNames?.[profile.id]?.trim() || profile.name
}

export interface SwitchProgress {
  ticket: ID
  stage: 'checking' | 'scanning' | 'copying' | 'finishing'
  label: string
  step: number
  total: number
}
export interface SwitchExtension {
  id: string
  name: string
  version: string
  pinned: boolean
  enabled: boolean
  store: boolean
  openPanel?: boolean
  notificationsOff?: boolean
  safetyWarning?: true
  limitedSites?: boolean
  siteLimits?: ArcSiteLimits
  offeredSearch?: boolean
  nativeMessaging?: boolean
}
export interface SwitchDestination {
  noteExport?: { imported: number; attached: number; repeated: number }
  easels?: import('./switchEasels').BoardReceipt
  sourceName?: string
  usedBookmarkBackup?: true
  recovered?: true
  littleSiteCount?: number
  contentRuleCount?: number
  pausedSearchCount?: number
  cookieReview?: SwitchCookieReview
  id: ID
  searchOrigin?: string
  archiveHours?: number
  downloadFolder?: string
  saveFolder?: string
  saveFormat?: import('./pageFormats').PageFormat
  name: string
  directory: string
  spaceId: ID
  spaces: number
  pages: number
  folders: number
  counts: SwitchCounts
  liveFolders?: ID[]
  extensions: SwitchExtension[]
}
export interface SwitchWindow {
  stayOnTop?: boolean
  spaceId: ID
  selection: Record<ID, ID | null>
  selectedPanes?: Record<ID, ID>
  layout: Partial<import('./bridge').WindowLayout>
}
export interface SwitchDeviceChoices {
  littleWindowSize?: { width: number; height: number }
  hiddenMediaPaths?: number
  disabledMediaSources?: import('./libraryMedia').MediaSource[]
  libraryPage?: import('./libraryPages').LibraryPage
  archiveNoticeSeen?: true
}
export interface SwitchReport {
  windowDate?: string
  archiveDate?: string
  askLittleProfile?: boolean
  blockLists?: SwitchBlockLists
  blockExceptionCount?: number
  dnsReview?: import('./dns').DNSReview
  graphicsReview?: boolean
  device?: SwitchDeviceChoices
  id: ID
  when: number
  profiles: SwitchDestination[]
  counts: SwitchCounts
  skipped: string[]
  spaceId: ID
  backup: string
  pausedSync?: boolean
  layout?: { sidebarWidth?: number; sidebarHidden?: boolean; toolbar?: boolean }
}
// A recovered Space has no reliable source Profile. Keep it on the receipt
// while excluding it from both the follow-up pickers and source lookups.
export function matchedProfiles(report?: SwitchReport) {
  return report?.profiles.filter((profile) => !profile.recovered) ?? []
}
export type NoteArchive = { position: number; name: string }
export interface NotePreview {
  ticket: ID
  profileId: ID
  skipped: number
  links: { id: ID; profileId: ID; title: string; where: string }[]
  items: {
    name: string
    archive?: NoteArchive
    title: string
    length: number
    repeated: boolean
    ambiguous: boolean
    formatted?: true
    images?: number
    omitted?: number
    target: ID
  }[]
}

export const archiveReviewSize = 8
export interface ArchiveReviewItem {
  title: string
  detail: string
  when: number
}

export const draftCategories = ['boostScripts', 'boostCSS'] as const
export type DraftCategory = (typeof draftCategories)[number]
export const draftReviewSize = 8
export interface DraftReviewItem {
  id: ID
  name: string
  host: string
  bytes: number
  design: boolean
}

export const pinReviewSize = 8
export interface PinVisitReview {
  location: string
  id: ID
  name: string
  saved: string
  current: string
  time: number
  back: number
  forward: number
}

export type SwitchReviewRequest =
  | { op: DraftCategory; ticket: ID; profileId: ID; offset: number }
  | { op: 'pinVisits'; ticket: ID; profileId: ID; offset: number }
  | { op: 'archivePage'; ticket: ID; group: number; offset: number }
export type SwitchReviewResult =
  | { stage: 'noteExportPreview'; preview: NotePreview }
  | { stage: 'boardPreview'; preview: import('./switchEasels').BoardPreview; images: Uint8Array[] }
  | { stage: DraftCategory; items: DraftReviewItem[] }
  | { stage: 'pinVisits'; visits: PinVisitReview[] }
  | { stage: 'archivePage'; items: ArchiveReviewItem[] }

export type NoteRequest =
  | { op: 'reviewNotes'; ticket: ID; profileId: ID }
  | { op: 'importNotes'; ticket: ID; targets: ID[] }
  | { op: 'cancelNotes'; ticket: ID }
export interface DocumentFilePreview {
  ticket: ID
  profileId: ID
  files: { id: ID; name: string; where: string; pdfPage?: number; mediaTime?: ArcMediaTime }[]
  ambiguous: number
  skipped: number
}
export type DocumentFileRequest =
  | { op: 'reviewDocuments'; ticket: ID; profileId: ID }
  | { op: 'linkDocuments'; ticket: ID; profileId: ID; ids: ID[] }
  | { op: 'cancelDocuments'; ticket: ID }
export type SwitchRequest =
  | DocumentFileRequest
  | NoteRequest
  | { op: 'choose'; backup?: boolean; boostCache?: boolean }
  | { op: 'inspect'; ticket: ID }
  | { op: SwitchVersionAction; ticket: ID; name: string }
  | SwitchReviewRequest
  | { op: 'reviewEasels'; ticket: ID }
  | { op: 'reviewNoteExport'; ticket: ID; choice: SwitchChoice; refresh?: ID }
  | { op: 'apply'; choice: SwitchChoice }
  | { op: 'cancel'; ticket: ID }
  | { op: 'report' }
  | { op: 'note'; profileId: ID; id: ID }
  | { op: 'file'; profileId: ID; id: ID }
  | { op: 'passwords' | 'addresses'; ticket: ID; profileId: ID }
  | { op: 'extension'; ticket: ID; profileId: ID; id: string }
export type SwitchResult =
  | { stage: 'chosen'; ticket: ID }
  | { stage: 'review'; preview: SwitchPreview }
  | SwitchReviewResult
  | { stage: 'done'; report: SwitchReport; reports?: SwitchReport[] }
  | { stage: 'error'; message: string }
  | { stage: 'unchanged'; message: string }
  | {
      stage: 'note'
      body: string
      formats?: import('./types').EaselFormat[]
      images?: import('./types').NoteImage[]
    }
  | { stage: 'notes'; preview: NotePreview }
  | { stage: 'notesImported'; added: number; attached: number; repeated: number }
  | { stage: 'file'; url: string }
  | { stage: 'documents'; preview: DocumentFilePreview }
  | { stage: 'documentsLinked'; linked: number }
  | { stage: 'installed'; name: string; disabled?: boolean }
  | { stage: 'cancelled' | 'empty' }

export function availableCounts(
  profile: SwitchProfile,
  categories: SwitchCategory[],
  bookmarkBackups: ID[] = [],
): SwitchCounts {
  const { counts, optionalIcons } = profile
  const history = categories.includes('history')
  const selectable = { ...counts }
  if (profile.bookmarkBackup && !bookmarkBackups.includes(profile.id)) {
    selectable.bookmarks = 0
    categories = categories.filter((key) => key !== 'bookmarks')
  }
  const little = categories.includes('littlePages')
  const blank = categories.includes('blankWindows')
  if (counts.navigation)
    selectable.navigation = !history
      ? 0
      : counts.navigation -
        (little ? 0 : (profile.littleNavigation ?? 0)) -
        (blank ? 0 : (profile.blankNavigation ?? 0))
  if (!categories.includes('archive') && profile.archiveNotes)
    selectable.notes = Math.max(0, (counts.notes ?? 0) - profile.archiveNotes)
  if (!counts.icons || !optionalIcons) return selectable
  const omitted = optionalIcons.reduce(
    (missing, group) =>
      group.sources.some((source) => categories.includes(source)) ? missing : missing + group.count,
    0,
  )
  const icons =
    counts.icons -
    (categories.includes('archive') ? 0 : (profile.archiveIcons ?? 0)) -
    (little ? 0 : (profile.littleIcons ?? 0)) -
    (blank ? 0 : (profile.blankIcons ?? 0)) -
    omitted
  return { ...selectable, icons }
}

// Arc caches Boosts at account level, without a Chromium Profile owner.
export function boostDestination(
  profiles: Pick<SwitchProfile, 'id' | 'directory'>[],
  choice: SwitchChoice,
) {
  return choice.boostTarget ?? profiles.find((p) => p.directory === 'Default')?.id ?? profiles[0]?.id
}

// A capture without an owner must never move to an unrelated Profile just
// because the original Default was unchecked in the review.
export function captureDestination(preview: Pick<SwitchPreview, 'profiles'>, choice: SwitchChoice) {
  if (choice.captureTarget !== undefined) return choice.captureTarget ?? undefined
  const home =
    preview.profiles.find((p) => p.directory === 'Default') ??
    (preview.profiles.length === 1 ? preview.profiles[0] : undefined)
  return home && choice.profiles.includes(home.id) ? home.id : undefined
}

export function countSwitch(sources: SwitchCounts[]) {
  const result: SwitchCounts = {}
  for (const [id] of switchCategories) {
    const sum = sources.reduce((sum, c) => sum + (c[id] ?? 0), 0)
    if (sum) result[id] = sum
  }
  return result
}

// The Markdown export has no Profile identifiers. A Profile with no
// assigned Space still needs a destination for its own bookmarks and data.
export function assignedSpaces(preview: SwitchPreview, choice: SwitchChoice, p: SwitchProfile) {
  const assigned = preview.markdownSpaces?.filter((_, i) => choice.spaceTargets?.[i] === p.id)
  return assigned?.length ? assigned : p.spaces
}
