import type { HistoryEntry } from './types'
import { expandSearch, searchOrigin } from './urls'
import { searchText } from './searchTerms'
import { webURL } from './webURL'

export type SiteVisit = { term: string; title: string; last: number; count: number }

// Only extract a term in the precise slot in the active search shortcut.
// A page on the same host, redirects, unrelated parameters and templates
// that place user input in the hostname are not a source of suggestions.
export function termReader(template: string) {
  const marker = 'arcsearchslot51e6'
  const origin = searchOrigin(template)
  const canonical = webURL(template.replaceAll('%s', marker))
  if (!origin || !canonical || template.includes(marker)) return
  const parts = canonical.href.split(marker)
  if (parts.length !== 2) return
  const [before, after] = parts
  const form = canonical.search.includes(marker)
  const path = canonical.pathname.includes(marker)
  return (url: string) => {
    if (url.length > 8192 || !url.startsWith(before) || !url.endsWith(after)) return
    const raw = url.slice(before.length, url.length - after.length)
    // Only the path slot can span segments. Do not fold a new query
    // parameter or fragment into a remembered term.
    if (
      !raw ||
      raw.length > 6144 ||
      /[?#]/.test(raw) ||
      (!path && raw.includes('/')) ||
      (form && raw.includes('&'))
    )
      return
    try {
      const term = decodeURIComponent(form ? raw.replaceAll('+', ' ') : raw)
      if (!term || term.length > 512 || term.trim() !== term || /[\p{Cc}\p{Bidi_Control}]/u.test(term))
        return
      // Opening the result will always use the current template.
      if (expandSearch(template, term)?.origin !== origin) return
      return term
    } catch {
      return
    }
  }
}

// Visits arrive newest first. Presentation and re-execution only need a
// display title and search text. The original URL never leaves the reader.
export function siteVisits(template: string, rows: HistoryEntry[]): SiteVisit[] {
  const read = termReader(template)
  if (!read) return []
  const found = new Map<string, SiteVisit>()
  for (const row of rows) {
    const term = read(row.url)
    if (!term) continue
    const key = searchText(term)
    const previous = found.get(key)
    if (previous) previous.count += row.visits
    else {
      const title = row.title?.trim()
      found.set(key, {
        term,
        title: (!title || title === row.url ? term : title).slice(0, 512),
        last: row.lastVisit,
        count: row.visits,
      })
      if (found.size === 512) break
    }
  }
  return [...found.values()]
}

// The field contains the user's spelling. Locate its end in the saved
// term, which can use a different number of UTF-16 units for the same
// text (e.g. a composed é vs e + combining acute). Only append a suffix
// at a real character boundary, never part of a case expansion.
export function siteCompletion(input: string, term?: string) {
  if (!input || !term) return ''
  const prefix = searchText(input)
  if (searchText(term.slice(0, input.length)) === prefix) return term.slice(input.length)
  if (!searchText(term).startsWith(prefix)) return ''
  let remaining = prefix.normalize('NFD').length
  let end = 0
  for (const char of term) {
    remaining -= searchText(char).normalize('NFD').length
    end += char.length
    if (remaining <= 0) break
  }
  return !remaining && searchText(term.slice(0, end)) === prefix ? term.slice(end) : ''
}

export function recentSearches(entries: SiteVisit[], query: string) {
  const prefix = searchText(query)
  if (!prefix) return entries.slice(0, 1)
  const candidates = entries.filter((row) => searchText(row.term).startsWith(prefix))
  // In the Mac recording 's' favors a repeated 'swi' over a more
  // recent 'swift'. From 'sw' on, recency wins until an exact match.
  const short = Array.from(prefix).length === 1
  const score = (r: SiteVisit) => r.last + (short ? Math.min(7, Math.log2(1 + r.count)) * 86400000 : 0)
  return candidates
    .sort(
      (a, b) =>
        Number(searchText(b.term) === prefix) - Number(searchText(a.term) === prefix) ||
        score(b) - score(a) ||
        b.last - a.last,
    )
    .slice(0, 14)
}
