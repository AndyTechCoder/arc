import { bookmarkKey } from './bookmarks'
import type { PageHistory } from './bridge'
import { settingsEntry, settingsRoute, siteSettingsEntry, siteSettingsOrigin } from './browserSettings'

export type HistoryView = 'date' | 'grouped' | 'syncedTabs'
export function historyView(url: string): HistoryView | undefined {
  const path = /^arc:\/\/history(?:\/(grouped|syncedTabs))?\/?$/i.exec(url)
  if (!path) return
  return !path[1] ? 'date' : path[1].toLowerCase() === 'grouped' ? 'grouped' : 'syncedTabs'
}
export function historyURL(view: HistoryView) {
  return 'arc://history' + (view === 'date' ? '' : '/' + view)
}

export function bookmarkView(url: string) {
  const found = /^arc:\/\/bookmarks\/?(?:\?(?:id=(\d+)|q=([^\s&#]{1,2048})))?$/i.exec(url)
  if (!found || (found[1] && !bookmarkKey(found[1]))) return
  const query = found[2] ? (new URLSearchParams('q=' + found[2]).get('q') ?? '') : ''
  return { folder: found[1] && found[1] !== '0' ? found[1] : '1', query }
}
export function bookmarkURL(folder: string, query = '') {
  return (
    'arc://bookmarks' +
    (query ? '/?q=' + encodeURIComponent(query) : folder === '1' ? '' : '/?id=' + folder)
  )
}

export function extensionView(url: string): string | undefined {
  const match =
    /^arc:\/\/extensions(?:\/(shortcuts)\/?|\/?(?:\?id=([a-p]{32})(?:#permissions)?)?)$/i.exec(url)
  if (!match) return
  return match[1] ? 'shortcuts' : (match[2]?.toLowerCase() ?? 'list')
}
export function extensionsURL(view: string = 'list') {
  return (
    'arc://extensions' +
    (view === 'shortcuts' ? '/shortcuts' : /^[a-p]{32}$/.test(view) ? '/?id=' + view : '')
  )
}

// Only roots that open a real utility, page or Library section are listed.
// No developer crash commands or generic passthrough to Chromium.
export const browserPages = [
  'acknowledgements',
  'archive',
  'boosts',
  'bookmarks',
  'chrome-urls',
  'credits',
  'downloads',
  'extensions',
  'history',
  'newtab',
  'password-manager',
  'settings',
  'shortcuts',
  'tasks',
  'version',
  'welcome',
] as const
type Entry = PageHistory['entries'][number]
export function webUIEntry(url: string): Entry | undefined {
  if (/^arc:\/\/version\/?$/i.test(url)) return { url: 'arc://version', title: 'About Version' }
  if (/^arc:\/\/(?:about|chrome-urls)\/?$/i.test(url))
    return { url: 'arc://chrome-urls', title: 'Arc URLs' }
  if (/^arc:\/\/credits\/?$/i.test(url)) return { url: 'arc://credits', title: 'Credits' }
  if (/^arc:\/\/acknowledgements\/?$/i.test(url))
    return { url: 'arc://acknowledgements', title: 'Acknowledgements' }
  const origin = siteSettingsOrigin(url)
  if (origin) return siteSettingsEntry(origin)
  const settings = settingsRoute(url)
  if (settings !== undefined) return settingsEntry(settings)
  const shelf = bookmarkView(url)
  if (shelf) return { url: bookmarkURL(shelf.folder, shelf.query), title: 'Bookmarks' }
  const view = historyView(url)
  if (view) return { url: historyURL(view), title: 'History' }
  const ext = extensionView(url)
  if (ext)
    return {
      url: extensionsURL(ext) + (/#permissions$/i.test(url) ? '#permissions' : ''),
      title: 'Extensions',
    }
  return undefined
}

// Keep subpage history per window. Discard the forward branch when a new
// section is opened after Back, just as for Chromium navigation entries.
export function visitWebUI(
  history: PageHistory | undefined,
  current: Entry,
  destination: Entry,
): PageHistory {
  const entries =
    history?.entries[history.index]?.url === current.url
      ? history.entries.slice(0, history.index + 1)
      : [current]
  if (current.url !== destination.url) entries.push(destination)
  if (entries.length > 100) entries.shift()
  return { entries, index: entries.length - 1 }
}
