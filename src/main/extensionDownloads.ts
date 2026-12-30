import { trackExtensionPermission } from './extensionPermissions'
import { shell, type Session } from 'electron'
import { lstat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { Download } from '../shared/types'
import { runningDownload } from '../shared/downloads'
import { chooseHeldFile, controlDownload, downloadFile, downloadsDirectory } from './downloads'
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

  const { permitted, access } = trackExtensionPermission(ses, 'downloads', () => subscribe())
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
  function subscribe() {
    library.watchDownloads(profile, allowed().length ? changed : undefined)
  }
  subscribe()

  const get = (id: unknown) => {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0)
      throw Error('Invalid download ID.')
    const row = library.numberedDownload(profile, id)
    return visibleTransfer(row) && row.profileId === profile ? row : undefined
  }

  // Chrome's reveal methods have no return value. Resolve the file ID or
  // Profile preference here. Paths never cross the extension bridge.
  let revealing = false
  for (const action of ['show', 'showDefaultFolder'] as const) {
    addExtensionMethod(ses, 'downloads.' + action, async (ext, ...args) => {
      const grant = access(ext)
      const ctx = owner()
      if (!ctx || ctx.library !== library || revealing || args.length !== (action === 'show' ? 1 : 0))
        return
      const current = () =>
        grant.current() &&
        selectedExtensionProfile(ctx, profile) &&
        ctx.window.isVisible() &&
        !ctx.window.isMinimized() &&
        extensionFocused(ctx, ses, ext.id)
      if (!current()) return
      revealing = true
      try {
        if (action === 'showDefaultFolder') {
          const folder = downloadsDirectory(ctx, profile)
          if (
            !folder ||
            !isAbsolute(folder) ||
            /\.(app|bundle|pkg|plugin|prefpane|workflow|action|service|component|kext|xpc|saver)$/i.test(
              resolve(folder),
            )
          )
            return
          const stat = await lstat(resolve(folder)).catch(() => undefined)
          if (stat?.isDirectory() && current() && downloadsDirectory(ctx, profile) === folder)
            await shell.openPath(folder)
          return
        }
        const id = args[0]
        let row = get(id)
        // onChanged can fire just before finishDownload records the file's
        // identity. Never reveal an unverified path, even during that gap.
        for (let i = 0; row?.state === 'completed' && !row.fileVersion && i < 20; i++) {
          const original = row
          await wait(15)
          if (!current()) return
          row = get(id)
          if (row?.id !== original.id || row.path !== original.path) return
        }
        if (!row || row.state !== 'completed' || !row.fileVersion || !isAbsolute(row.path)) return
        const stamp = await downloadFile(row)
        if (typeof stamp === 'string' || !current()) return
        const latest = get(id)
        if (
          latest?.id === row.id &&
          latest.state === 'completed' &&
          latest.path === row.path &&
          latest.fileVersion === row.fileVersion
        )
          shell.showItemInFolder(row.path)
      } finally {
        revealing = false
      }
    })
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
        profile,
        name,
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
}
