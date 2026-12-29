import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import type { Extension, Session } from 'electron'
import type { LibraryDB } from './storage'
import { extensionHost } from './extensionHost'
import { optionalRights } from '../shared/extensionRights'
import { optionalPermissions } from './extensionPermissions'

type Collection = 'bookmarks' | 'readingList'
type Grant = { path: string; version: string; edit: boolean }
interface Controls {
  read: (candidate: Pick<Extension, 'id' | 'path' | 'version'>) => Grant | undefined
  change: (id: string, access: 'read' | 'write' | 'off' | 'limit') => void
}
type Watch = (send: (name: string, ...args: unknown[]) => void) => () => void

// These collections share a grant policy, never a set of grants. Neither a
// manifest permission nor the user's choice for one collection authorizes
// the other. Resolve both the extension and the Profile from this Session.
export function collectionAccess(permission: Collection, label: string) {
  const controls = new WeakMap<Session, Controls>()
  const access = (ses: Session) => controls.get(ses)

  function declared(ext: Extension | null) {
    const permissions = ext?.manifest.permissions
    return Array.isArray(permissions) && permissions.includes(permission)
  }
  function bind(ses: Session, library: LibraryDB, profile: string, watch: Watch) {
    const router = extensionHost(ses)?.ctx?.router
    if (!router || controls.has(ses)) return
    const key = 'extension-' + permission + '-' + profile
    const grants = () => library.get<Record<string, Grant>>(key, {})
    const read: Controls['read'] = (ext) => {
      const row = grants()[ext.id]
      if (row && ext.path && ext.version && row.path === ext.path && row.version === ext.version)
        return row
      return undefined
    }
    function live(id: string) {
      const ext = ses.extensions.getExtension(id)
      if (!ext) return
      if (declared(ext)) return read(ext)
      const grant = optionalPermissions(ses)?.collection(ext, permission)
      if (grant) return { ...grant, version: ext.version, path: ext.path }
      return
    }
    function permitted(ext: Extension, write = false) {
      const current = live(ext.id)
      if (!current || current.path !== ext.path || current.version !== ext.version) {
        if (optionalRights(ext.manifest).includes(permission))
          throw Error('Request access to ' + label + ' with permissions.request first.')
        throw Error('Allow access to ' + label + ' in Extensions → Details first.')
      }
      if (write && !current.edit)
        throw Error('Allow changes to ' + label + ' in Extensions → Details first.')
    }

    let unwatch: (() => void) | undefined
    function subscribe(exclude?: string) {
      unwatch?.()
      unwatch = undefined
      const targets = ses.extensions
        .getAllExtensions()
        // Optional listeners may subscribe before approval. An installed
        // listener is a candidate only, recheck its grant at delivery.
        .filter(
          (ext) =>
            ext.id !== exclude &&
            (optionalRights(ext.manifest).includes(permission) || (declared(ext) && !!read(ext))),
        )
        .map((ext) => ext.id)
      if (!targets.length) return
      unwatch = watch((event, ...args) => {
        for (const id of targets) {
          try {
            if (live(id)) router!.sendEvent(id, permission + '.' + event, ...args)
          } catch {
            // A worker exiting must never fail an already committed edit.
          }
        }
      })
    }
    const change: Controls['change'] = (id, mode) => {
      const entries = grants()
      const optional = optionalPermissions(ses)
      const active = ses.extensions.getExtension(id)
      if (mode === 'off') {
        if (!declared(active)) optional?.revoke(id, permission)
        if (!Object.hasOwn(entries, id)) return
        delete entries[id]
      } else {
        const ext = active
        if (ext && mode !== 'read' && optional?.collection(ext, permission)) {
          optional.edit(id, permission, mode === 'write')
          return
        }
        if (!ext || !declared(ext) || !ext.path || !ext.version)
          throw Error('Enable an extension with the ' + permission + ' permission first.')
        // A delayed request to revoke edits cannot itself grant access.
        if (mode === 'limit' && !read(ext)) return
        if (mode === 'write' && !read(ext)) throw Error('Allow access to ' + label + ' first.')
        entries[id] = { version: ext.version, path: ext.path, edit: mode === 'write' }
      }
      library.put(key, entries)
      subscribe()
    }
    controls.set(ses, { read, change })
    whenExtensionLoads(ses, (ext) => {
      // Invalidate a replacement permanently, even if the old version
      // is later restored to its former path.
      if (grants()[ext.id] && (!declared(ext) || !read(ext))) change(ext.id, 'off')
      else subscribe()
    })
    whenExtensionUnloads(ses, (ext) => subscribe(ext.id))
    subscribe()
    return permitted
  }
  return { access, bind }
}
