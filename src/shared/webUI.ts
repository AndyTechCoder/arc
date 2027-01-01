import { bookmarkKey } from './bookmarks'
import type { PageHistory } from './bridge'
import { settingsEntry, settingsRoute, siteSettingsEntry, siteSettingsOrigin } from './browserSettings'

export type HistoryView = 'date' | 'grouped' | 'syncedTabs'
export const maxInternalSearch = 2048

// Only these pages take a search in the address. In particular, parameters
// on a Settings subpage cannot turn it into a valid command.
export function webSearch(url: string) {
  if (!url.includes('?')) return
  const match =
    /^arc:\/\/(history(?:\/grouped)?|settings|bookmarks)\/?\?(q|search)=([^&#]{0,18432})$/i.exec(url)
  if (!match) return
  const path = match[1].toLowerCase()
  const key = path === 'settings' ? 'search' : 'q'
  if (match[2] !== key) return
  try {
    const query = decodeURIComponent(match[3].replaceAll('+', ' '))
    if (query.length > maxInternalSearch || /[\p{Cc}\p{Cs}]/u.test(query)) return
    return { base: 'arc://' + path, key, query }
  } catch {
    return
  }
}

// Keep find terms in this window's navigation entries only. The sidebar,
// archive and other windows retain the page name and section.
export function webDocumentURL(url: string, previous?: string) {
  const search = webSearch(url)
  // Bookmarks searches the whole tree but keeps the selected folder.
  if (search?.base === 'arc://bookmarks' && previous) {
    const shelf = bookmarkView(previous)
    if (shelf) return bookmarkURL(shelf.folder)
  }
  return search?.base ?? url
}

export function webSearchURL(base: string, query: string) {
  if (!query) return base
  const key = base === 'arc://settings' ? 'search' : 'q'
  return base + (base.endsWith('/grouped') ? '?' : '/?') + new URLSearchParams([[key, query]])
}

export function historyView(url: string): HistoryView | undefined {
  const path = /^arc:\/\/history(?:\/(grouped|syncedTabs))?\/?$/i.exec(webDocumentURL(url))
  if (!path) return
  return !path[1] ? 'date' : path[1].toLowerCase() === 'grouped' ? 'grouped' : 'syncedTabs'
}
export function historyURL(view: HistoryView, query = '') {
  return webSearchURL(
    'arc://history' + (view === 'date' ? '' : '/' + view),
    view === 'syncedTabs' ? '' : query,
  )
}

export function bookmarkView(url: string) {
  const search = webSearch(url)
  if (search?.base === 'arc://bookmarks') return { folder: '1', query: search.query }
  const found = /^arc:\/\/bookmarks\/?(?:\?id=(\d+))?$/i.exec(url)
  if (!found || (found[1] && !bookmarkKey(found[1]))) return
  return { folder: found[1] && found[1] !== '0' ? found[1] : '1', query: '' }
}
export function bookmarkURL(folder: string, query = '') {
  return query
    ? webSearchURL('arc://bookmarks', query)
    : 'arc://bookmarks' + (folder === '1' ? '' : '/?id=' + folder)
}

export function extensionView(url: string): string | undefined {
  const match =
    /^arc:\/\/extensions(?:\/(shortcuts|configureCommands|sitePermissions(?:\/allSites)?)\/?|\/?(?:\?id=([a-p]{32})(?:#(?:permissions|options))?)?)$/i.exec(
      url,
    )
  if (!match) return
  if (match[1]?.toLowerCase() === 'sitepermissions') return 'sitePermissions'
  if (match[1]?.toLowerCase() === 'sitepermissions/allsites') return 'allSites'
  return match[1] ? 'shortcuts' : (match[2]?.toLowerCase() ?? 'list')
}
export function extensionsURL(view: string = 'list') {
  if (view === 'sitePermissions') return 'arc://extensions/sitePermissions'
  if (view === 'allSites') return 'arc://extensions/sitePermissions/allSites'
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
// These built-in pages render a searchable, printable document.
export function isNoticePage(url: string) {
  return ['arc://credits', 'arc://acknowledgements', 'arc://version', 'arc://chrome-urls'].includes(url)
}

type Entry = PageHistory['entries'][number]
export function webUIEntry(url: string): Entry | undefined {
  if (/^arc:\/\/version\/?$/i.test(url)) return { url: 'arc://version', title: 'About Version' }
  if (/^arc:\/\/(?:about|chrome-urls)\/?$/i.test(url))
    return { url: 'arc://chrome-urls', title: 'Arc URLs' }
  if (/^arc:\/\/credits\/?$/i.test(url)) return { url: 'arc://credits', title: 'Credits' }
  if (/^arc:\/\/acknowledgements\/?$/i.test(url))
    return { url: 'arc://acknowledgements', title: 'Acknowledgements' }
  const search = webSearch(url)
  if (search)
    return {
      url: webSearchURL(search.base, search.query),
      title:
        search.key === 'search'
          ? 'Settings'
          : search.base === 'arc://bookmarks'
            ? 'Bookmarks'
            : 'History',
    }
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
      url: extensionsURL(ext) + (/#(?:permissions|options)$/i.exec(url)?.[0].toLowerCase() ?? ''),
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
  replace = false,
): PageHistory {
  const entries =
    history?.entries[history.index]?.url === current.url
      ? history.entries.slice(0, history.index + 1)
      : [current]
  if (replace) entries[entries.length - 1] = destination
  else if (current.url !== destination.url) entries.push(destination)
  if (entries.length > 100) entries.shift()
  return { entries, index: entries.length - 1 }
}
