import { produceWithPatches, type Patch } from 'immer'
import { afterPermissionVisit, checkUnusedSite, permissionWeek } from '../shared/unusedPermissions'
import { webURL } from '../shared/webURL'
import type { WorkspaceStore } from './storage'
import { broadcast } from './windows'

function publish(store: WorkspaceStore, patches: Patch[]) {
  if (patches.length && !store.commit(store.revision, patches)) {
    broadcast(store, 'patch', { revision: store.revision, patches })
  }
}

// Observe committed top-level documents, independent of History. Do not
// write a visit each time a title, favicon, subframe or hash changes.
export function notePermissionVisit(
  store: WorkspaceStore,
  profileId: string,
  url: string,
  now = Date.now(),
) {
  const origin = webURL(url)?.origin
  if (!origin) return
  const slot = store.data.profiles.findIndex((p) => p.id === profileId)
  if (store.data.profiles[slot]?.removeUnusedPermissions === false) return
  const visits = store.data.profiles[slot]?.sites[origin]?.permissionVisits
  if (
    !visits ||
    !Object.values(visits).some((last) => typeof last === 'number' && last < permissionWeek(now))
  )
    return
  const [, patches] = produceWithPatches(store.data, (data) => {
    afterPermissionVisit(data.profiles[slot].sites[origin], now)
  })
  publish(store, patches)
}

export function reviewUnusedPermissions(store: WorkspaceStore, now = Date.now()) {
  const [, patches] = produceWithPatches(store.data, (data) => {
    for (const [i, p] of store.data.profiles.entries()) {
      for (const [origin, s] of Object.entries(p.sites)) {
        // Profiles imported from Arc may have thousands of blocks and
        // no grants. Skip these before creating any draft objects.
        if (
          !s.permissionVisits &&
          !s.removedPermissions &&
          (!s.permissions || !Object.values(s.permissions).includes('allow'))
        )
          continue
        const site = data.profiles[i].sites[origin]
        checkUnusedSite(site, now, p.removeUnusedPermissions !== false)
        if (!Object.keys(site).length) delete data.profiles[i].sites[origin]
      }
    }
  })
  publish(store, patches)
}

export function watchUnusedPermissions(store: WorkspaceStore) {
  reviewUnusedPermissions(store)
  const timer = setInterval(() => reviewUnusedPermissions(store), 86_400_000)
  timer.unref()
  return () => clearInterval(timer)
}
