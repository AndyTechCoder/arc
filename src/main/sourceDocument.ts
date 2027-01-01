import type { NavigationEntry, WebContents } from 'electron'
import { sourceURL } from '../shared/urls'
import type { VisitKind } from '../shared/historyImport'
import { addressIntent } from './navigationKinds'

// Electron reports the network URL for a source document's frame,
// navigation events and history entries. Only getURL() retains the
// visible scheme. Record the request before the first navigation event.
// Nothing here survives the live WebContents.
const requests = new WeakMap<WebContents, Set<string>>()
const prefix = 'view-source:'

export function loadDocument(guest: WebContents, url: string, transition?: VisitKind, recheck = false) {
  const source = sourceURL(url)
  if (source) {
    const addresses = requests.get(guest) ?? new Set<string>()
    addresses.add(source.href.slice(prefix.length))
    requests.set(guest, addresses)
  }
  const cancel = addressIntent(guest, url, transition)
  const request = guest.loadURL(url, recheck ? { extraHeaders: 'Cache-Control: max-age=0\n' } : {})
  return cancel ? request.finally(cancel) : request
}

export function possibleSource(guest: WebContents, url: string) {
  return requests.get(guest)?.has(url) ?? false
}

// Redirects can change the address. Retain only candidates that are
// still in the live history. The same URL can have both representations.
export function committedSource(guest: WebContents) {
  const visible = sourceURL(guest.getURL())
  const prior = requests.get(guest)
  if (!prior && !visible) return
  const retained = new Set<string>()
  if (visible) retained.add(visible.href.slice(prefix.length))
  if (prior)
    for (const { url } of guest.navigationHistory.getAllEntries()) if (prior.has(url)) retained.add(url)
  if (retained.size) requests.set(guest, retained)
  else requests.delete(guest)
}

// navigationHistory.restore() rejects a full view-source address and
// would run the website if passed the underlying URL. Let the original
// live stack handle Back/Forward. Exclude ambiguous inactive entries
// from both durable snapshots and transfers to a new WebContents.
export function replayableEntries(guest: WebContents, index: number, entries: NavigationEntry[]) {
  if (!requests.has(guest)) return entries
  return entries.map((entry, i) =>
    i !== index && possibleSource(guest, entry.url)
      ? { url: prefix + entry.url, title: entry.title }
      : entry,
  )
}
