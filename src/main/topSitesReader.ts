import type { ID } from '../shared/types'
import type { HistoryReader } from './historyReader'
import type { TopSitesAnswer } from './topSites'

const lifetime = 30000
const limit = 4

// Share the worker between Profiles but never the result. Counting changes
// on the entire SQLite connection also counted window positions, downloads
// and other Profiles' activity, repeatedly restarting a large scan.
export class TopSitesReader {
  private worker?: HistoryReader
  private idle?: NodeJS.Timeout
  private readonly cache = new Map<ID, { sites: Promise<TopSitesAnswer>; until: number }>()
  private readonly pending = new Set<{ profile: ID; forgotten: boolean }>()

  constructor(private open: () => HistoryReader) {}

  changed(profile: ID, removed: boolean) {
    this.cache.delete(profile)
    // An earlier snapshot may have left the cache after an intervening
    // write or a Profile switch. Never release it after a deletion.
    if (removed)
      for (const read of this.pending) {
        if (read.profile === profile) read.forgotten = true
      }
  }

  query(profile: ID) {
    const now = Date.now()
    const cached = this.cache.get(profile)
    if (cached && cached.until > now) return cached.sites
    this.worker ??= this.open()
    let reading: Promise<TopSitesAnswer>
    try {
      reading = this.worker.extension({ op: 'topSites', profile })
    } catch (error) {
      // A full queue still has active jobs. A failed startup has none.
      if (!this.pending.size) this.close()
      throw error
    }
    clearTimeout(this.idle)
    let failed = false
    const read = { profile, forgotten: false }
    this.pending.add(read)
    const sites: Promise<TopSitesAnswer> = reading
      .then(
        (rows) => (read.forgotten ? [] : rows),
        (error) => {
          // Closing the window or deleting this history invalidated the
          // result before the worker stopped. Match the late success path.
          if (read.forgotten) return []
          failed = true
          if (this.cache.get(profile)?.sites === sites) this.cache.delete(profile)
          throw error
        },
      )
      .finally(() => {
        this.pending.delete(read)
        if (this.pending.size || !this.worker) return
        if (failed) this.close()
        else this.idle = setTimeout(() => this.close(), lifetime).unref()
      })
    for (const [id, entry] of this.cache) if (entry.until <= now) this.cache.delete(id)
    if (this.cache.size >= limit) this.cache.delete(this.cache.keys().next().value!)
    const until = Math.min(now + lifetime, new Date(now).setHours(24, 0, 0, 0))
    this.cache.set(profile, { sites, until })
    return sites
  }

  close() {
    clearTimeout(this.idle)
    for (const read of this.pending) read.forgotten = true
    this.cache.clear()
    this.worker?.close()
    this.worker = undefined
  }
}
