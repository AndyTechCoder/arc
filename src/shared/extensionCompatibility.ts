// Review the saved and fresh manifests independently. A publisher can
// change either list between the last Arc launch and the store download.
export function requestsNativeMessaging(manifest: Record<string, unknown>) {
  return [manifest.permissions, manifest.optional_permissions].some(
    (list) => Array.isArray(list) && list.includes('nativeMessaging'),
  )
}

export const nativeMessagingNotice =
  'Arc Rebuilt doesn’t support native messaging. Features that connect to a companion desktop app may be unavailable.'

// A Profile can exclude sites from all extensions independently of an
// individual extension's access mode. No origins or grants are carried over.
export type ArcSiteLimits = {
  extension?: 'click' | 'specific'
  profile?: true
}

export function siteLimitSummary(limits?: ArcSiteLimits) {
  const access =
    limits?.extension === 'specific'
      ? 'Access on specific sites'
      : limits?.extension === 'click'
        ? 'Access on click'
        : ''
  const excluded = limits?.profile === true ? 'Sites excluded by this Profile' : ''
  return [access, excluded].filter(Boolean).join(' · ')
}

export function limitedSitesNotice(limits?: ArcSiteLimits, pending = false) {
  const access =
    limits?.extension === 'specific'
      ? 'Arc allowed automatic access on specific sites.'
      : limits?.extension === 'click'
        ? 'Arc required a click for site access.'
        : ''
  const excluded = limits?.profile === true ? 'The Profile excluded sites for all extensions.' : ''
  const warning = pending
    ? 'It will stay off until you review those limits in Manage Extensions.'
    : 'Arc Rebuilt can’t apply those limits. Turning it on allows the access listed here.'
  return [
    access || (!excluded && 'Arc limited which sites this extension could access.'),
    excluded,
    warning,
  ]
    .filter(Boolean)
    .join(' ')
}

// Keep the manifest spelling in review, Details and update comparisons. An
// explanation describes what the extension requests, not a grant. Several
// capabilities still need their own per-Profile choice or a user gesture.
const explanations = new Map([
  ['activeTab', 'Read the current page or take a screenshot when you use the extension'],
  ['alarms', 'Schedule tasks to run in the background'],
  ['bookmarks', 'Request access to read and change bookmarks in this Profile'],
  [
    'browsingData',
    'See browsing data settings and ask before deleting history, cached files or site data in this Profile',
  ],
  ['clipboardRead', 'Read what you copy to the clipboard'],
  ['clipboardWrite', 'Replace the contents of the clipboard'],
  ['contentSettings', 'Request access to see and restrict site permissions'],
  ['contextMenus', 'Add menu commands that can receive the link or text you select'],
  ['cookies', 'Read and change cookies on sites the extension can access'],
  ['declarativeContent', 'Change the toolbar button on matching pages'],
  ['declarativeNetRequest', 'Use rules to block or change network requests'],
  ['declarativeNetRequestWithHostAccess', 'Use rules to block or change requests on allowed sites'],
  ['declarativeNetRequestFeedback', 'See which requests matched the extension’s rules'],
  ['downloads', 'Manage downloads, request new files and ask to move files to the Trash'],
  ['downloads.open', 'Ask you to open a downloaded document or media file in its default app'],
  ['downloads.ui', 'Hide automatic download progress and previews in this Profile'],
  ['downloads.shelf', 'Hide automatic download progress and previews in this Profile'],
  ['favicon', 'Read saved site icons in this Profile'],
  [
    'privacy',
    'Request access to link auditing, referrers, Do Not Track, page preloading, search suggestions, translation offers, WebRTC and autofill settings',
  ],
  ['fontSettings', 'Request access to installed fonts and website font preferences'],
  ['history', 'Request access to read browsing history and ask to change it'],
  ['idle', 'Know when this device is active, idle or locked'],
  ['management', 'See installed extensions in this Profile, including disabled ones'],
  ['notifications', 'Show desktop notifications'],
  ['offscreen', 'Run a hidden extension page in the background'],
  ['pageCapture', 'Ask to save the complete active page, including content outside the visible area'],
  ['power', 'Keep your computer or display awake'],
  ['readingList', 'Read and change entries in the Reading List'],
  ['scripting', 'Run scripts or change styles on pages the extension can access'],
  ['search', 'Send searches to the default search engine in this Profile from a new or existing tab'],
  ['sessions', 'Request access to see and reopen recently closed tabs'],
  ['sidePanel', 'Show an extension page beside your tabs'],
  ['storage', 'Save extension data in this Profile'],
  ['system.cpu', 'Read processor details and usage'],
  ['system.display', 'See connected displays and their arrangement'],
  ['system.memory', 'Read installed and available memory'],
  ['system.storage', 'See attached storage devices and their capacity'],
  ['tabGroups', 'See and organize groups of open tabs'],
  ['tabs', 'See the titles, addresses and icons of open tabs in this Profile'],
  ['topSites', 'Request access to your most visited sites'],
  ['tts', 'Read text aloud with installed voices'],
  ['unlimitedStorage', 'Store extension data beyond the usual quota'],
  ['webNavigation', 'See the addresses of pages and embedded frames as you browse in this Profile'],
  ['webRequest', 'Observe network requests on sites the extension can access'],
])
export function permissionLabel(permission: string, optional = false) {
  if (optional && permission === 'bookmarks')
    return 'bookmarks · Read bookmark titles, addresses and folders in this Profile'
  if (optional && permission === 'readingList')
    return 'readingList · Read saved articles, addresses, read status and dates in this Profile'
  if (optional && permission === 'downloads')
    return 'downloads · See download addresses, suggest filenames, manage transfers in this Profile, request new files and ask to move a file to the Trash. Imported downloads stay private.'
  if (optional && permission === 'contentSettings')
    return 'contentSettings · See site settings and block features like JavaScript, sound and notifications in this Profile. Only you can grant site access.'
  if (optional && permission === 'privacy')
    return 'privacy · See and restrict link auditing, page preloading and online search suggestions in this Profile. Only you can turn them on. See and restrict the referrer setting without receiving addresses. See and turn on Do Not Track for this Profile. See and restrict WebRTC network routes for calls. See and restrict address and payment autofill settings without access to saved entries. See and restrict translation offers and automatic translation without receiving page text.'
  if (optional && permission === 'fontSettings')
    return 'fontSettings · List installed fonts and change the default fonts and sizes for new tabs in this Profile'
  if (optional && permission === 'history')
    return 'history · Read addresses, page titles and visit times in this Profile, including imported visits'
  if (optional && permission === 'topSites')
    return 'topSites · Read the titles and addresses of your most visited sites in this Profile'
  if (optional && permission === 'sessions')
    return 'sessions · List and reopen up to 25 recently closed tabs in this Profile, including imported tabs'
  const meaning = explanations.get(permission)
  return meaning ? permission + ' · ' + meaning : permission
}

function reviewable(item: unknown): item is string {
  return typeof item === 'string' && !!item.trim() && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(item)
}

// A browser-owned sheet can scroll. Bound its DOM and input size, reject
// malformed entries and never truncate the grant at the end of a long list.
export function reviewAccess(permissions: readonly string[] = [], hosts: readonly string[] = []) {
  if (!Array.isArray(permissions) || !Array.isArray(hosts)) return
  const access = new Set<string>()
  let length = 0
  for (const list of [permissions, hosts])
    for (const item of list) {
      if (!reviewable(item) || item.length > 512 || item !== item.trim()) return
      length += item.length
      access.add(item)
      if (length > 1024 * 1024 || access.size > 8192) return
    }
  return [...access]
}
