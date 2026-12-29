import { hasOptional } from './extensionPermissions'
import { whenExtensionLoads, whenExtensionUnloads } from './extensionEvents'
import type { Extension, Session } from 'electron'
import { setTimeout as wait } from 'node:timers/promises'
import type { Download } from '../shared/types'
import { runningDownload } from '../shared/downloads'
import {
  availablePath,
  chooseHeldFile,
  controlDownload,
  downloadFile,
  downloadsDirectory,
} from './downloads'
import { extensionTypeIcon } from './fileIcons'
import { beginExtensionDownload } from './extensionDownloadRequest'
import {
  describeTransfer,
  downloadFilter,
  extensionDownload,
  iconSize,
  transferDelta,
  visibleTransfer,
} from './extensionDownloadItems'
import {
  addExtensionMethod,
  extensionHost,
  selectedExtensionProfile,
  extensionFocused,
} from './extensionHost'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'

export function bindExtensionDownloads(
  ses: Session,
  library: LibraryDB,
  profile: string,
  owner: () => WindowContext | undefined,
) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return

  function permitted(ext: Extension) {
    const list = ext.manifest.permissions
    return (Array.isArray(list) && list.includes('downloads')) || hasOptional(ses, ext, 'downloads')
  }
  const allowed = () => ses.extensions.getAllExtensions().filter(permitted)
  function changed(before?: Download, after?: Download) {
    try {
      const row = after ?? before
      if (!visibleTransfer(row) || row.profileId !== profile) return
      const targets = allowed()
      if (!targets.length) return
      const send = (name: string, value: unknown) => {
        for (const ext of targets) router?.sendEvent(ext.id, 'downloads.' + name, value)
      }
      const id = library.downloadNumber(row.id)
      if (!after) return send('onErased', id)
      const current = describeTransfer(after, id)
      if (!visibleTransfer(before)) return send('onCreated', current)
      if (before.profileId !== profile) return
      const delta = transferDelta(describeTransfer(before, id), current)
      if (delta) send('onChanged', delta)
    } catch {
      // The Profile may have shut down. Never interrupt the download.
    }
  }
  // Removing and re-granting permission while a sheet is open must
  // never turn that old sheet into a request by the new grant.
  const grants = new Map<string, symbol>()
  const subscribe = () => library.watchDownloads(profile, allowed().length ? changed : undefined)
  const accessChanged = (id: string) => {
    grants.delete(id)
    subscribe()
  }
  whenExtensionLoads(ses, ({ id }) => accessChanged(id))
  whenExtensionUnloads(ses, ({ id }) => accessChanged(id))
  subscribe()

  const access = (ext: Extension) => {
    const { id, path, version } = ext
    const grant = grants.get(id) ?? Symbol()
    const current = () => {
      const active = ses.extensions.getExtension(id)
      return (
        grants.get(id) === grant &&
        active?.path === path &&
        active.version === version &&
        permitted(active)
      )
    }
    const check = () => {
      if (!permitted(ext) || !current()) throw Error('This extension requires the downloads permission.')
    }
    grants.set(id, grant)
    check()
    return { current, check }
  }
  const get = (id: unknown) => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0)
      throw Error('Invalid download ID.')
    const row = library.numberedDownload(profile, id)
    return visibleTransfer(row) && row.profileId === profile ? row : undefined
  }

  let requesting = false
  addExtensionMethod(ses, 'downloads.download', async (ext, options) => {
    const grant = access(ext)
    const { address, name } = extensionDownload(options)
    const ctx = owner()
    if (!ctx || ctx.library !== library || !selectedExtensionProfile(ctx, profile))
      throw Error('Open a window in this Profile first.')
    if (requesting) throw Error('Another extension download is waiting.')
    const focused = () => extensionFocused(ctx, ses, ext.id)
    if (!focused()) throw Error('Use an active window to request a download.')
    const current = () => grant.current() && selectedExtensionProfile(ctx, profile)
    requesting = true
    try {
      const by =
        ext.name
          .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '')
          .trim()
          .slice(0, 80) || 'Extension'
      const target = await chooseHeldFile(
        ctx,
        () => availablePath(downloadsDirectory(ctx, profile), name),
        () => current() && focused(),
        'Download from ' + address.origin + ' requested by “' + by + '”',
      )
      if (!target || !current() || !focused()) throw Error()
      const id = await beginExtensionDownload(ses, {
        ctx,
        profileId: profile,
        address,
        target,
        requestedBy: { id: ext.id, name: by },
        current,
      })
      grant.check()
      return id
    } catch {
      // Do not surface local pathnames or filesystem errors to the caller.
      throw Error('The download was cancelled or could not be started.')
    } finally {
      requesting = false
    }
  })

  addExtensionMethod(ses, 'downloads.getFileIcon', async (ext, id, options) => {
    const { check } = access(ext)
    const size = iconSize(options)
    const row = get(id)
    if (!row) throw Error('No such download.')
    const url = await extensionTypeIcon(row.name, size).catch(() => undefined)
    check()
    if (get(id)?.id !== row.id) throw Error('No such download.')
    if (!url) throw Error('Unable to get the file icon.')
    return url
  })

  addExtensionMethod(ses, 'downloads.search', async (ext, query) => {
    const { check } = access(ext)
    const filter = downloadFilter(query)
    const rows = filter.id === undefined ? library.downloads(profile) : [get(filter.id)]
    const items = await Promise.all(
      rows.filter(visibleTransfer).map(async (row) => {
        const item = describeTransfer(row, library.downloadNumber(row.id))
        if (item.exists) item.exists = typeof (await downloadFile(row)) !== 'string'
        return item
      }),
    )
    check()
    return filter.select(items)
  })
  for (const action of ['cancel', 'pause', 'resume'] as const) {
    addExtensionMethod(ses, 'downloads.' + action, async (ext, id) => {
      const { check } = access(ext)
      const ctx = owner()
      const row = get(id)
      if (!ctx || ctx.library !== library || !row) throw Error('No such download.')
      if (!runningDownload(row)) {
        if (action === 'cancel') return
        throw Error('The transfer has finished.')
      }
      if (action === 'pause' && row.state === 'paused') return
      if (action === 'resume' && row.state !== 'paused') throw Error('The transfer is not paused.')
      await controlDownload(ctx, row.id, action)
      check()
      // Clients often await cancel(id) then erase({ id }). Chromium can
      // deliver the terminal event on a subsequent turn.
      for (let i = 0; i < 100; i++) {
        const updated = get(id)
        if (
          !updated ||
          !runningDownload(updated) ||
          (action === 'pause' && updated.state === 'paused') ||
          (action === 'resume' && updated.state === 'progressing')
        )
          return
        await wait(20)
        check()
      }
      throw Error('The transfer did not change state.')
    })
  }
  addExtensionMethod(ses, 'downloads.erase', async (ext, query) => {
    const { check } = access(ext)
    const filter = downloadFilter(query)
    // Only explicit IDs, with all additional constraints honored. An
    // extension can remove a history entry, never the underlying file.
    if (filter.id === undefined) throw Error('Choose a download by ID.')
    const ctx = owner()
    const row = get(filter.id)
    if (!ctx || ctx.library !== library || !row || runningDownload(row)) return []
    const item = describeTransfer(row, filter.id)
    if (item.exists) item.exists = typeof (await downloadFile(row)) !== 'string'
    if (!filter.select([item]).length) return []
    check()
    if (get(filter.id)?.id !== row.id) return []
    await controlDownload(ctx, row.id, 'remove', { checkRemoval: check })
    check()
    return get(filter.id) ? [] : [filter.id]
  })
  return accessChanged
}
