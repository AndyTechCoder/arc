import type { Extension, Session } from 'electron'
import type { BookmarkEdit } from '../shared/bookmarks'
import type { LibraryDB } from './storage'
import { addExtensionMethod } from './extensionHost'
import { collectionAccess } from './extensionCollection'

const access = collectionAccess('bookmarks', 'bookmarks')
export const extensionBookmarks = access.access

export function bindExtensionBookmarks(ses: Session, library: LibraryDB, profile: string) {
  const requireGrant = access.bind(ses, library, profile, (send) =>
    library.bookmarks.forProfile(profile).watch((changes) => {
      for (const change of changes) send(change.type, ...change.args)
    }),
  )
  if (!requireGrant) return
  const permitted = (ext: Extension, write = false) => {
    requireGrant(ext, write)
    return library.bookmarks.forProfile(profile)
  }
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
