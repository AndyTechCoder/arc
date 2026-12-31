import type { Extension, Session } from 'electron'
import type { LibraryDB } from './storage'
import { send, windows } from './windows'
import { trackExtensionPermission } from './extensionPermissions'
import { addExtensionMethod } from './extensionHost'

// A download manager owns one vote in its Profile, shared by its worker,
// pages and the older shelf API. A page refresh must not release that vote.
// A fresh browser session, extension load or grant starts without one.
const quiet = new WeakMap<LibraryDB, Set<string>>()

export function quietDownloadProfiles(library: LibraryDB) {
  return Array.from(quiet.get(library) ?? [])
}

type Permission = 'downloads.ui' | 'downloads.shelf'

export function bindDownloadUI(
  ses: Session,
  library: LibraryDB,
  profile: string,
  checkDownloads: (ext: Extension) => void,
) {
  const hidden = new Map<string, Permission>()
  const publish = () => {
    let ids = quiet.get(library)
    if (!ids) quiet.set(library, (ids = new Set()))
    if (ids.has(profile) === !!hidden.size) return
    if (hidden.size) ids.add(profile)
    else ids.delete(profile)
    const profiles = quietDownloadProfiles(library)
    // Includes Little Arc. Private windows have their own in-memory Library.
    for (const ctx of windows.values()) {
      if (ctx.library === library) send(ctx, 'quietDownloadsChanged', profiles)
    }
  }
  function release(id: string, right?: Permission) {
    if (right && hidden.get(id) !== right) return
    if (hidden.delete(id)) publish()
  }
  for (const right of ['downloads.ui', 'downloads.shelf'] as const) {
    const grant = trackExtensionPermission(ses, right, (id) => release(id, right))
    const modern = right === 'downloads.ui'
    const method = modern ? 'downloads.setUiOptions' : 'downloads.setShelfEnabled'
    addExtensionMethod(ses, method, (ext, enabled) => {
      if (typeof enabled !== 'boolean') throw Error('Expected a boolean.')
      checkDownloads(ext)
      if (!grant.permitted(ext)) throw Error(method + ' requires the "' + right + '" permission')
      grant.access(ext)
      if (enabled) hidden.delete(ext.id)
      else hidden.set(ext.id, right)
      publish()
      // The caller has released its own hold even when another manager
      // keeps the UI hidden. Do not retain a stale hold on error.
      if (enabled && hidden.size)
        throw Error('Another extension has disabled the ' + (modern ? 'download UI' : 'shelf'))
    })
  }
  return (id: string) => release(id)
}
