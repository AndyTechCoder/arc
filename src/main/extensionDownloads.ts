import { bindDownloadUI } from './extensionDownloadUI'
import { bindDownloadNames } from './extensionDownloadNames'
import { trackExtensionPermission } from './extensionPermissions'
import { askApplication } from './browserQuestions'
import { extensionLabel } from './extensionAccess'
import { whenExtensionInvoked } from './extensionEvents'
import { withExtensionQuestion } from './extensionWindow'
import { sheetActive } from './sheets'
import { BrowserWindow, shell, type Session } from 'electron'
import { lstat } from 'node:fs/promises'
import { basename, isAbsolute, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { Download } from '../shared/types'
import { openableDownload, runningDownload } from '../shared/downloads'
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

  const actions = new Map<
    string,
    { ctx: WeakRef<WindowContext>; page?: string; time: number; current: () => boolean }
  >()
  const { permitted, access } = trackExtensionPermission(ses, 'downloads', (id) => {
    actions.delete(id)
    names.revoke(id)
    restoreUI(id)
    subscribe()
  })
  const restoreUI = bindDownloadUI(ses, library, profile, access)
  const allowed = () => ses.extensions.getAllExtensions().filter(permitted)
  const names = bindDownloadNames(ses, library, profile, allowed, access)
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
      if (!visibleTransfer(before)) {
        const preview = names.pending.get(id)
        if (!preview) return send('onCreated', current)
        const delta = transferDelta(preview.item, current)
        for (const target of targets) {
          if (!preview.recipients.get(target.id)?.())
            router?.sendEvent(target.id, 'downloads.onCreated', current)
          else if (delta) router?.sendEvent(target.id, 'downloads.onChanged', delta)
        }
        return
      }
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

  async function verified(id: unknown, current: () => boolean) {
    if (!current()) return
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
      return { row: latest, stamp }
    return undefined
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
        const file = await verified(args[0], current)
        if (file && current()) shell.showItemInFolder(file.row.path)
      } finally {
        revealing = false
      }
    })
  }

  // A background worker may receive the click from an options page,
  // popup or toolbar action. Keep that action in the browser, bind it to
  // both live grants and the selected tab, and consume it just once.
  const opening = trackExtensionPermission(ses, 'downloads.open', (id) => actions.delete(id))
  whenExtensionInvoked(ses, (ctx, id) => {
    actions.delete(id)
    const ext = ses.extensions.getExtension(id)
    if (
      !ext ||
      !permitted(ext) ||
      !opening.permitted(ext) ||
      ctx.library !== library ||
      !selectedExtensionProfile(ctx, profile)
    )
      return
    const download = access(ext)
    const open = opening.access(ext)
    actions.set(id, {
      ctx: new WeakRef(ctx),
      page: ctx.state.activePageId,
      time: performance.now(),
      current: () => download.current() && open.current(),
    })
  })
  let asking = false
  addExtensionMethod(ses, 'downloads.open', async (ext, id) => {
    const action = actions.get(ext.id)
    actions.delete(ext.id)
    access(ext)
    opening.access(ext)
    if (!get(id)) throw Error('Invalid downloadId')
    const ctx = action?.ctx.deref()
    const win = BrowserWindow.getFocusedWindow()
    const required = 'Opening a download requires a recent user gesture.'
    if (!ctx || !action || !win || asking || performance.now() - action.time > 5000)
      throw Error(required)
    const current = () =>
      action.current() &&
      ctx.library === library &&
      selectedExtensionProfile(ctx, profile) &&
      ctx.state.activePageId === action.page &&
      !sheetActive(ctx) &&
      ctx.window.isVisible() &&
      !ctx.window.isMinimized() &&
      !win.isDestroyed() &&
      win.isVisible() &&
      win.isFocused() &&
      (win === ctx.window || win.getParentWindow() === ctx.window) &&
      extensionFocused(ctx, ses, ext.id)
    if (!current()) throw Error(required)
    const checked = async () => {
      const file = await verified(id, current)
      if (!file || file.stamp.mode & 0o111n || !openableDownload(file.row) || !current())
        throw Error('This download can’t be opened.')
      return file.row
    }
    asking = true
    try {
      const row = await checked()
      const name = basename(row.path)
      if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(name)) throw Error('This download can’t be opened.')
      const origin = new URL(row.source).origin
      const by = extensionLabel(ext.name) || ext.id
      const { response } = await withExtensionQuestion(win, () =>
        askApplication(win, {
          type: 'question',
          message: 'Allow “' + by + '” to open “' + name + '”?',
          detail: 'This file from ' + origin + ' will open in its default app.',
          buttons: ['Cancel', 'Open Once'],
          cancelId: 0,
          defaultId: 0,
          noLink: true,
        }),
      )
      if (response !== 1) throw Error('Open cancelled.')
      const latest = await checked()
      if (
        !current() ||
        latest.id !== row.id ||
        latest.path !== row.path ||
        latest.fileVersion !== row.fileVersion ||
        latest.source !== row.source
      )
        throw Error('This download changed.')
      if (await shell.openPath(row.path).catch(() => true)) throw Error('Could not open this download.')
    } finally {
      asking = false
    }
  })

  let requesting = false
  addExtensionMethod(ses, 'downloads.download', async (ext, options) => {
    const grant = access(ext)
    const { address, name, folders, preferExisting } = extensionDownload(options)
    const ctx = owner()
    if (!ctx || ctx.library !== library || !selectedExtensionProfile(ctx, profile))
      throw Error('Open a window in this Profile first.')
    if (requesting) throw Error('Another extension download is waiting.')
    const focused = () => extensionFocused(ctx, ses, ext.id)
    if (!focused()) throw Error('Use an active window to request a download.')
    const current = () => grant.current() && selectedExtensionProfile(ctx, profile)
    requesting = true
    try {
      const by = extensionLabel(ext.name).slice(0, 80) || 'Extension'
      const target = await chooseHeldFile(ctx, profile, name, () => current() && focused(), {
        message: 'Download from ' + address.origin + ' requested by “' + by + '”',
        folders,
        preferExisting,
      })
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
    for (const [id, preview] of names.pending)
      if ((filter.id === undefined || filter.id === id) && preview.recipients.get(ext.id)?.())
        items.unshift(preview.item)
    return filter.select(items)
  })
  for (const action of ['cancel', 'pause', 'resume'] as const) {
    addExtensionMethod(ses, 'downloads.' + action, async (ext, id) => {
      const { check } = access(ext)
      const ctx = owner()
      const pending = typeof id === 'number' && names.pending.get(id)
      if (action === 'cancel' && pending && pending.recipients.get(ext.id)?.()) return pending.cancel()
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
