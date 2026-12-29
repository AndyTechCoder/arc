import type { DatabaseSync } from 'node:sqlite'
import { bookmarkPNG } from '../shared/bookmarks'
import type { CommandBookmark } from '../shared/bridge'
import { internationalHost, nonASCII, searchText } from '../shared/searchTerms'
import { webURL } from '../shared/webURL'

const limit = 50
const word = /[\p{Letter}\p{Mark}\p{Number}]/u
function testFor(term: string, prefix: boolean) {
  if (!term) return /(?!)/
  // Match a literal term at a word boundary. JS \b only handles ASCII.
  const text = term.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&')
  return new RegExp(
    '(?:^|[^\\p{Letter}\\p{Mark}\\p{Number}])' +
      text +
      (prefix ? '' : '(?:$|[^\\p{Letter}\\p{Mark}\\p{Number}])'),
    'u',
  )
}
type Entry = { id: string; title: string; url: string; label: string; address: string; alias: string }
function* entries(db: DatabaseSync, profile: string): Generator<Entry> {
  const read = db.prepare(
    'SELECT id,title,url FROM bookmarks WHERE profile=? AND url IS NOT NULL ORDER BY used DESC,added DESC,id DESC',
  )
  read.setReturnArrays(true)
  for (const [id, title, url] of read.iterate(profile) as unknown as Iterable<
    [number, string, string]
  >) {
    yield {
      id: String(id),
      title,
      url,
      label: searchText(title),
      address: searchText(url).replace(/^https?:\/\//, ''),
      alias: internationalHost(url),
    }
  }
}

// Only the read-only worker retains search fields. Bound the text budget
// and cache one Profile at a time. Oversized libraries still stream in full.
export class BookmarkIndex {
  private snapshot?: { profile: string; revision: number; rows?: Entry[] }
  constructor(private db: DatabaseSync) {}
  read(profile: string) {
    const revision = Number(
      this.db.prepare('SELECT revision FROM bookmarkState WHERE profile=?').get(profile)?.revision,
    )
    if (this.snapshot?.profile !== profile || this.snapshot.revision !== revision) {
      this.snapshot = { profile, revision }
      const rows: Entry[] = []
      let size = 0
      for (const row of entries(this.db, profile)) {
        size += row.title.length + row.url.length + row.alias.length
        if (size > 12 * 1024 * 1024) return entries(this.db, profile)
        rows.push(row)
      }
      this.snapshot.rows = rows
    }
    return this.snapshot.rows ?? entries(this.db, profile)
  }
  // Recording a use does not count as a tree edit or invalidate Undo.
  update(profile: string, id?: string) {
    if (this.snapshot?.profile !== profile) return
    if (!id) {
      this.snapshot = undefined
      return
    }
    const rows = this.snapshot.rows
    if (!rows) return
    const at = rows.findIndex((row) => row.id === id)
    if (at > 0) rows.unshift(...rows.splice(at, 1))
  }
}

// A bookmark may never have been visited. Keep it in the bookmark model,
// including its original title even when an existing visit has another one.
export function matchingBookmarks(
  db: DatabaseSync,
  profile: string,
  input: string,
  index?: BookmarkIndex,
): CommandBookmark[] {
  const query = searchText(input.trim())
  if (!query || query.length > 32768 || !word.test(query)) return []
  // Keep the keyword matcher bounded. An edited URL can be as long as
  // a saved bookmark, so compare its entire address prefix literally.
  const longPrefix = query.length > 256 ? query.replace(/^https?:\/\//, '') : ''
  if (longPrefix && (/\s/.test(longPrefix) || !/[./:?#]/.test(longPrefix))) return []
  const terms = longPrefix ? [] : query.split(/\s+/)
  if (terms.length > 8) return []
  // Chromium allows prefixes throughout the query from the third character.
  // For shorter queries the default word parser permits two Hangul syllables.
  const tests = terms.map((term) => {
    const prefix = query.length >= 3 || (term.length >= 2 && /^\p{Script=Hangul}/u.test(term))
    const label = testFor(term, prefix),
      part = term.replace(/^https?:\/\//, '')
    return { label, address: term === part ? label : testFor(part, prefix) }
  })
  const international = nonASCII.test(query)
  const exact = new Map<string, Entry>(),
    leading = new Map<string, Entry>(),
    other = new Map<string, Entry>()
  for (const row of index ? index.read(profile) : entries(db, profile)) {
    if (longPrefix && !row.address.startsWith(longPrefix)) continue
    // Each group keeps its 50 most recently used distinct destinations.
    // A later exact hit can still outrank a newer prefix or path match.
    const target = row.label === query ? exact : row.label.startsWith(query) ? leading : other
    if (target.size >= limit) continue
    let matches = true
    for (const { label, address } of tests) {
      if (
        label.test(row.label) ||
        address.test(row.address) ||
        (international && row.alias && label.test(row.alias))
      )
        continue
      matches = false
      break
    }
    if (!matches || target.has(row.url) || !webURL(row.url)) continue
    target.set(row.url, row)
    if (exact.size === limit) break
  }

  const rows: CommandBookmark[] = []
  const seen = new Set<string>()
  for (const { id, title, url } of [...exact.values(), ...leading.values(), ...other.values()]) {
    if (seen.has(url)) continue
    rows.push({ id, title, url })
    seen.add(url)
    if (rows.length === limit) break
  }
  // Reuse only sanitized icons already saved with the bookmark. Never contact
  // a site to decorate suggestions or let images dominate a keystroke reply.
  if (rows.length) {
    const icon = db.prepare('SELECT image FROM bookmarkImages WHERE profile=? AND url=?')
    let remaining = 128 * 1024
    for (const row of rows) {
      const image = icon.get(profile, row.url)?.image
      if (bookmarkPNG(image) && image.length <= remaining) {
        row.favicon = image
        remaining -= image.length
      }
    }
  }
  return rows
}
