import { lstatSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { folderIdentity } from './recentFolder'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'
import type { ID } from '../shared/types'

interface Choice {
  path: string
  identity: string
  at: number
}

// An in-flight native sheet must not undo a subsequent change in Settings,
// even a reset to the same Downloads directory. These tokens are per Profile.
const revisions = new WeakMap<LibraryDB, Map<ID, object>>()

function invalidate(library: LibraryDB, id: ID) {
  let profiles = revisions.get(library)
  if (!profiles) revisions.set(library, (profiles = new Map()))
  profiles.set(id, {})
}

export function forgetSaveDirectory(library: LibraryDB, id: ID, since = 0) {
  invalidate(library, id)
  const key = 'save-directory-' + id
  const last = library.get<Choice | null>(key, null)
  if (last && (!since || last.at >= since)) library.put(key, null)
}

export function setDownloadsDirectory(library: LibraryDB, id: ID, path: string) {
  library.put('directory-' + id, path)
  forgetSaveDirectory(library, id)
}

function identity(path: string) {
  if (typeof path !== 'string' || !isAbsolute(path)) return
  try {
    const folder = lstatSync(path)
    if (folder.isDirectory()) return folderIdentity(folder)
  } catch {
    // The volume may be unplugged. Never recreate the path.
  }
  return undefined
}

// Only suggests a starting directory to a native file picker. This never
// grants access to a folder, changes the tray or redirects automatic writes.
export function saveDirectory(ctx: WindowContext, id: ID, fallback: string) {
  const { library } = ctx
  const key = 'save-directory-' + id
  const regular = ctx.options.mode !== 'incognito'
  const revision = revisions.get(library)?.get(id)
  const last = regular && library.get<Choice | null>(key, null)
  const directory = last && last.identity && identity(last.path) === last.identity ? last.path : fallback
  return {
    directory,
    remember(path: string) {
      if (
        !regular ||
        ctx.window.isDestroyed() ||
        !ctx.store.data.profiles.some((p) => p.id === id) ||
        revisions.get(library)?.get(id) !== revision
      )
        return
      const token = identity(path)
      if (!token) return
      library.put(key, { path, identity: token, at: Date.now() })
      invalidate(library, id)
    },
  }
}
