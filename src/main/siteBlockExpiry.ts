import { produceWithPatches } from 'immer'
import { expireSiteBlocks, nextSiteBlockExpiry } from '../shared/sitePatterns'
import type { WorkspaceStore } from './storage'
import { broadcast } from './windows'

// The request checks use wall time directly. This alarm removes elapsed
// rules from Settings and refreshes loaded pages (including muted tabs).
// A restored backup and a newly applied switch both use the same path.
export function watchSiteBlockExpiry(store: WorkspaceStore) {
  let timer: NodeJS.Timeout | undefined
  function schedule() {
    clearTimeout(timer)
    let earliest = Infinity
    for (const p of store.data.profiles) earliest = Math.min(earliest, nextSiteBlockExpiry(p))
    if (earliest === Infinity) return
    const delay = Math.max(0, Math.min(0x7fff_ffff, earliest - Date.now()))
    timer = setTimeout(clean, delay)
    timer.unref()
  }
  function clean() {
    const now = Date.now()
    const [, patches] = produceWithPatches(store.data, (data) => {
      for (const p of data.profiles) if (p.timedSiteBlocks) expireSiteBlocks(p, now)
    })
    // A long wait may have hit Node's timeout limit, or the clock may
    // have moved back. A successful edit schedules its own next deadline.
    if (!patches.length) return schedule()
    if (!store.commit(store.revision, patches))
      broadcast(store, 'patch', { revision: store.revision, patches })
  }
  store.onSiteBlockChange = schedule
  schedule()
  return () => {
    clearTimeout(timer)
    store.onSiteBlockChange = undefined
  }
}
