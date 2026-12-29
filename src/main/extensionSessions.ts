import type { Extension, Session } from 'electron'
import { recentEntries, sessionLimit, sessionPreview } from '../shared/extensionSessions'
import { uid } from '../shared/workspace'
import type { ArchiveEntry } from '../shared/types'
import type { WorkspaceStore } from './storage'
import { requestTab } from './extensionWindows'
import { readable, describeExtensionTab } from './extensionTabAccess'
import {
  addExtensionMethod,
  extensionFocused,
  extensionHost,
  selectedExtensionProfile,
} from './extensionHost'
import { send, type WindowContext } from './windows'

export function bindExtensionSessions(
  ses: Session,
  store: WorkspaceStore,
  profile: string,
  owner: () => WindowContext | undefined,
  guard: (ext: Extension) => () => void,
) {
  const restoring = new Set<string>()
  let targets: string[] = []
  let unwatch: (() => void) | undefined
  let entries = new Map<ArchiveEntry, string>()
  let snapshot: ArchiveEntry[] | undefined

  // Keep opaque handles only for this Profile's current 25 results.
  // Never send a Sidebar ID, session history or the names of its Spaces.
  function refresh(notify = true) {
    if (snapshot === store.data.archive) return
    snapshot = store.data.archive
    const next = new Map(recentEntries(snapshot, profile).map((row) => [row, entries.get(row) ?? uid()]))
    const prior = [...entries.keys()]
    entries = next
    if (!notify || (prior.length === next.size && [...next.keys()].every((row, i) => prior[i] === row)))
      return
    for (const id of targets) {
      const ext = ses.extensions.getExtension(id)
      if (!ext) continue
      try {
        guard(ext)()
        extensionHost(ses)?.ctx?.router.sendEvent(id, 'sessions.onChanged')
      } catch {
        // A revocation or worker shutdown can race with a committed edit.
      }
    }
  }

  addExtensionMethod(ses, 'sessions.getRecentlyClosed', (ext, filter) => {
    guard(ext)()
    const max = sessionLimit(filter)
    refresh()
    return [...entries]
      .slice(0, max)
      .map(([row, token]) => sessionPreview(row, token, (url) => readable(ext, url, undefined, ses)))
  })
  addExtensionMethod(ses, 'sessions.getDevices', (ext, filter) => {
    guard(ext)()
    sessionLimit(filter)
    // There is no Chrome Sync service for this Profile.
    return []
  })
  addExtensionMethod(ses, 'sessions.restore', async (ext, token) => {
    const requireAccess = guard(ext)
    requireAccess()
    const target = owner()
    if (
      !target ||
      target.store !== store ||
      target.options.mode !== 'browser' ||
      !selectedExtensionProfile(target, profile) ||
      !extensionFocused(target, ses, ext.id)
    )
      throw Error('Open a regular browser window with this Profile selected first.')
    refresh()
    const row = [...entries].find(([, id]) => token === undefined || token === id)?.[0]
    if (!row || restoring.has(row.id)) throw Error('No matching recently closed tab.')
    restoring.add(row.id)
    try {
      const guest = await requestTab(target, ses, (key) =>
        send(target, 'extensionRestore', {
          profileId: profile,
          key,
          entryId: row.id,
          when: row.when,
          pages: row.tab.pages.map((p) => p.url),
        }),
      )
      requireAccess()
      return { lastModified: Math.trunc(Date.now() / 1000), tab: describeExtensionTab(guest, ext) }
    } finally {
      restoring.delete(row.id)
    }
  })
  return (ids: string[]) => {
    targets = ids
    if (!targets.length) {
      unwatch?.()
      unwatch = undefined
      entries.clear()
      snapshot = undefined
    } else if (!unwatch) {
      refresh(false)
      unwatch = store.watchArchive(refresh)
    }
  }
}
