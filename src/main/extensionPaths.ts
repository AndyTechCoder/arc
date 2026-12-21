import type { Session } from 'electron'
import { realpathSync } from 'node:fs'
import { basename, dirname, join, normalize, sep } from 'node:path'

type ProfileStorage = Pick<Session, 'getStoragePath'>
const resolved = new WeakMap<ProfileStorage, string>()
const folder = 'Web Store Extensions'

export function extensionPath(ses: ProfileStorage) {
  return join(ses.getStoragePath()!, folder)
}

// On macOS, Electron can name the session under /var while an installer
// verified against realpath uses /private/var. Recognize both spellings of
// the same Profile. Never resolve a developer folder into a managed one.
export function storeRootFor(ses: ProfileStorage, path: string) {
  if (normalize(path) !== path) return
  const root = extensionPath(ses)
  if (path.startsWith(root + sep)) return root
  if (basename(dirname(dirname(path))) !== folder) return
  let canonical = resolved.get(ses)
  if (!canonical) {
    try {
      canonical = join(realpathSync.native(ses.getStoragePath()!), folder)
      resolved.set(ses, canonical)
    } catch {
      return
    }
  }
  return path.startsWith(canonical + sep) ? canonical : undefined
}
