import type { PageHistory } from './bridge'
import { settingsEntry, settingsRoute } from './browserSettings'

export type HistoryView = 'date' | 'grouped' | 'syncedTabs'
export function historyView(url: string): HistoryView | undefined {
  const path = /^arc:\/\/history(?:\/(grouped|syncedTabs))?\/?$/i.exec(url)
  if (!path) return
  return !path[1] ? 'date' : path[1].toLowerCase() === 'grouped' ? 'grouped' : 'syncedTabs'
}
export function historyURL(view: HistoryView) {
  return 'arc://history' + (view === 'date' ? '' : '/' + view)
}

type Entry = PageHistory['entries'][number]
export function webUIEntry(url: string): Entry | undefined {
  const settings = settingsRoute(url)
  if (settings !== undefined) return settingsEntry(settings)
  const view = historyView(url)
  if (view) return { url: historyURL(view), title: 'History' }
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
