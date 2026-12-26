import type { Extension, Session } from 'electron'
import type { BookmarkEdit } from '../shared/bookmarks'
import type { LibraryDB } from './storage'
import { addExtensionMethod, extensionHost } from './extensionHost'

type Grant = { path: string; version: string; edit: boolean }
interface Controls {
  read: (candidate: Pick<Extension, 'id' | 'path' | 'version'>) => Grant | undefined
  change: (id: string, access: 'read' | 'write' | 'off') => void
}
const controls = new WeakMap<Session, Controls>()
export function extensionBookmarks(ses: Session) {
  return controls.get(ses)
}
function declared(ext: Extension | null): ext is Extension {
  const permissions = ext?.manifest.permissions
  return Array.isArray(permissions) && permissions.includes('bookmarks')
}

// The renderer never chooses the Profile for extension calls. Both installed
// extension documents and MV3 workers use this session's own local collection.
export function bindExtensionBookmarks(ses: Session, library: LibraryDB, profile: string) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  const key = 'extension-bookmarks-' + profile
  const grants = () => library.get<Record<string, Grant>>(key, {})
  const read: Controls['read'] = (ext) => {
    const row = grants()[ext.id]
    if (row && ext.path && ext.version && row.path === ext.path && row.version === ext.version)
      return row
    return undefined
  }
  function live(id: string) {
    const ext = ses.extensions.getExtension(id)
    return declared(ext) ? read(ext) : undefined
  }
  function permitted(ext: Extension, write = false) {
    const current = live(ext.id)
    if (!current || !declared(ext) || current.path !== ext.path || current.version !== ext.version)
      throw Error('Allow access to bookmarks in Extensions → Details first.')
    if (write && !current.edit) throw Error('Allow changes to bookmarks in Extensions → Details first.')
    return library.bookmarks.forProfile(profile)
  }

  let unwatch: (() => void) | undefined
  function subscribe(exclude?: string) {
    unwatch?.()
    unwatch = undefined
    const targets = ses.extensions
      .getAllExtensions()
      .filter((ext) => ext.id !== exclude && declared(ext) && !!read(ext))
      .map((ext) => ext.id)
    if (!targets.length) return
    unwatch = library.bookmarks.forProfile(profile).watch((changes) => {
      for (const id of targets) {
        try {
          if (!live(id)) continue
          for (const change of changes) router!.sendEvent(id, 'bookmarks.' + change.type, ...change.args)
        } catch {
          // A worker exiting must never fail an already committed edit.
        }
      }
    })
  }
  const change: Controls['change'] = (id, access) => {
    const entries = grants()
    if (access === 'off') {
      if (!Object.hasOwn(entries, id)) return
      delete entries[id]
    } else {
      const ext = ses.extensions.getExtension(id)
      if (!declared(ext) || !ext.path || !ext.version)
        throw Error('Enable an extension with the bookmarks permission first.')
      if (access === 'write' && !read(ext)) throw Error('Allow access to bookmarks first.')
      entries[id] = { version: ext.version, path: ext.path, edit: access === 'write' }
    }
    library.put(key, entries)
    subscribe()
  }
  controls.set(ses, { read, change })
  ses.extensions.on('extension-loaded', (_, ext) => {
    // A package replacement invalidates the previous grant, even if an
    // older version is later restored at its original path.
    if (grants()[ext.id] && (!declared(ext) || !read(ext))) change(ext.id, 'off')
    else subscribe()
  })
  ses.extensions.on('extension-unloaded', (_, ext) => subscribe(ext.id))
  subscribe()

  for (const name of ['get', 'getChildren', 'getSubTree', 'getTree', 'getRecent', 'search'] as const) {
    addExtensionMethod(ses, 'bookmarks.' + name, (ext, value) => permitted(ext).read(name, value))
  }
  for (const kind of ['create', 'update', 'move', 'remove', 'removeTree'] as const) {
    addExtensionMethod(ses, 'bookmarks.' + kind, (ext, value, details) => {
      const model = permitted(ext, true)
      // The model validates each argument before touching any rows. Only
      // the registered API method determines the kind of operation.
      const edit =
        kind === 'create'
          ? { kind, entry: value }
          : kind === 'update'
            ? { kind, id: value, changes: details }
            : kind === 'move'
              ? { kind, id: value, destination: details }
              : { kind, id: value }
      return model.edit(edit as BookmarkEdit)
    })
  }
}
