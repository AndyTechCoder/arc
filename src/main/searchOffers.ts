import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { Profile, SiteSearch } from '../shared/types'
import { engineRows } from '../shared/engines'
import { unclaimedSearches } from '../shared/search'
import { queryHash } from './commandChoices'
import { hostOf, searchOrigin } from '../shared/urls'
import { searchHomepage } from '../shared/searchDiscovery'

const limit = 256

// A site's suggestion stays with browsing history until explicitly
// activated. Never put these rows in sidebar snapshots or sync.
export class SearchOffers {
  private attempts = new Map<string, Map<string, symbol>>()
  constructor(private readonly db: DatabaseSync) {
    db.exec(`CREATE TABLE IF NOT EXISTS searchOffers (
      profile TEXT NOT NULL, keywordHash TEXT NOT NULL, seen INTEGER NOT NULL,
      id TEXT, name TEXT, template TEXT, PRIMARY KEY(profile, keywordHash)
    )`)
  }

  begin(profile: Profile, origin: string, now = Date.now()) {
    const site = searchHomepage(origin)
    if (!site || site.origin !== origin || !available(profile, site.keyword)) return
    const key = queryHash(site.keyword)
    const { id } = profile
    let tried = this.attempts.get(id)
    if (!tried) this.attempts.set(id, (tried = new Map()))
    if (tried.has(key) || tried.size >= limit) return
    const attempt = Symbol()
    tried.set(key, attempt)
    if (
      this.db.prepare('SELECT 1 FROM searchOffers WHERE profile=? AND keywordHash=?').get(id, key) ||
      this.full(id)
    )
      return
    return (current: Profile, entry: Pick<SiteSearch, 'name' | 'template'>) => {
      if (
        current.id !== id ||
        this.attempts.get(id)?.get(key) !== attempt ||
        !available(current, site.keyword) ||
        searchOrigin(entry.template) !== origin ||
        this.full(id)
      )
        return false
      return !!this.db
        .prepare(
          'INSERT OR IGNORE INTO searchOffers(profile,keywordHash,seen,id,name,template) VALUES(?,?,?,?,?,?)',
        )
        .run(id, key, now, randomUUID(), entry.name, entry.template).changes
    }
  }

  private full(id: string) {
    return (
      Number(this.db.prepare('SELECT count(*) AS n FROM searchOffers WHERE profile=?').get(id)?.n) >=
      limit
    )
  }

  list(profile: Profile): SiteSearch[] {
    const items: SiteSearch[] = []
    for (const row of this.db
      .prepare(
        'SELECT id,name,template FROM searchOffers WHERE profile=? AND id IS NOT NULL ORDER BY name COLLATE NOCASE',
      )
      .all(profile.id)) {
      const { id, name, template } = row
      if (typeof id !== 'string' || typeof name !== 'string' || typeof template !== 'string') continue
      const origin = searchOrigin(template)
      const site = origin && searchHomepage(origin)
      if (site) items.push({ id, name, keyword: site.keyword, template, inactive: true })
    }
    return unclaimedSearches(profile, items)
  }

  dismiss(profile: string, id: string) {
    // Drop the URL, identity and site-supplied label. Only a suppression
    // key remains until the associated history is cleared.
    return !!this.db
      .prepare('UPDATE searchOffers SET id=NULL,name=NULL,template=NULL WHERE profile=? AND id=?')
      .run(profile, id).changes
  }

  forget(profile: string, urls?: Iterable<string>, since = 0) {
    // Invalidate pending replies too, even if the request beat its first
    // visit into the history database.
    if (!urls) {
      this.attempts.delete(profile)
      this.db.prepare('DELETE FROM searchOffers WHERE profile=? AND seen>=?').run(profile, since)
      return
    }
    const attempts = this.attempts.get(profile)
    if (!attempts && !this.db.prepare('SELECT 1 FROM searchOffers WHERE profile=?').get(profile)) return
    const keys = new Set<string>()
    for (const url of urls) {
      const site = searchHomepage(url)
      if (site) keys.add(queryHash(site.keyword))
    }
    for (const key of keys) attempts?.delete(key)
    if (keys.size)
      this.db
        .prepare(
          'DELETE FROM searchOffers WHERE profile=? AND keywordHash IN (SELECT value FROM json_each(?))',
        )
        .run(profile, JSON.stringify([...keys]))
  }
}

function available(p: Profile, keyword: string) {
  return ![...p.searches, ...engineRows(p)].some(
    (s) => s.keyword.toLowerCase() === keyword || hostOf(s.template) === keyword,
  )
}
