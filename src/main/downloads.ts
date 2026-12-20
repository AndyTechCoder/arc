import {
  app,
  dialog,
  nativeImage,
  screen,
  shell,
  type DownloadItem,
  type Session,
  type WebContents,
} from 'electron'
import { lstat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { basename, join, parse } from 'node:path'
import type { DownloadOp } from '../shared/bridge'
import type { Download, ID } from '../shared/types'
import { uid } from '../shared/workspace'
import { hostOf } from '../shared/urls'
import { onDevice } from './localModel'
import { downloadName, fileStamp, moveDownload, nameInput, type NameInput } from './downloadRename'
import type { BigIntStats } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { broadcast, fromGuest, send, type WindowContext } from './windows'

const running = new Map<ID, { item: DownloadItem; data: Download }>()
export const downloadsDirectory = (ctx: WindowContext, profileId?: ID) =>
  ctx.library.get(
    profileId ? 'directory-' + profileId : 'directory',
    ctx.library.get('directory', app.getPath('downloads')),
  )

export async function chooseDirectory(
  ctx: WindowContext,
  { profileId, reset }: { profileId: ID; reset?: boolean },
) {
  if (reset) {
    ctx.library.put('directory-' + profileId, app.getPath('downloads'))
    return app.getPath('downloads')
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window, {
    title: 'Save downloads to',
    defaultPath: downloadsDirectory(ctx, profileId),
    properties: ['openDirectory', 'createDirectory'],
  })
  if (!canceled && filePaths[0]) ctx.library.put('directory-' + profileId, filePaths[0])
  return downloadsDirectory(ctx, profileId)
}

export function availablePath(directory: string, filename: string) {
  const safe =
    basename(filename)
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .replace(/^[.\s]+|[.\s]+$/g, '') || 'Download'
  const { name, ext } = parse(safe)
  const reserved = new Set([...running.values()].map((r) => r.data.path))
  let path = join(directory, safe)
  for (let i = 1; existsSync(path) || reserved.has(path); i++)
    path = join(directory, name + ' (' + i + ')' + ext)
  return path
}

// A context-menu “Save … As” must ask where to save even when the
// Profile sends ordinary downloads straight to its downloads directory.
const prompted = new WeakMap<WebContents, { url: string; expires: number }>()
export function downloadAs(guest: WebContents, url: string) {
  if (guest.isDestroyed()) return
  prompted.set(guest, { url: url.split('#')[0], expires: Date.now() + 30_000 })
  guest.downloadURL(url)
}
export function listenForDownloads(ses: Session, profileId: ID) {
  ses.on('will-download', (event, item, guest: WebContents) => {
    const ctx = fromGuest(guest)
    if (!ctx) {
      event.preventDefault()
      return
    }
    const pointer = screen.getCursorScreenPoint()
    const bounds = ctx.window.getContentBounds()
    const point = { x: pointer.x - bounds.x, y: pointer.y - bounds.y }
    const filename = item.getFilename()
    const destination = availablePath(downloadsDirectory(ctx, profileId), filename)
    const pending = prompted.get(guest)
    const explicit =
      pending &&
      pending.expires > Date.now() &&
      item.getURLChain().some((s) => s.split('#')[0] === pending.url)
    if (explicit) prompted.delete(guest)
    const ask =
      explicit ||
      (ctx.store.data.profiles.find((p) => p.id === profileId)?.askDownload ??
        ctx.store.data.settings.askDownload)
    if (ask) item.setSaveDialogOptions({ defaultPath: destination })
    else item.setSavePath(destination)
    const data: Download = {
      id: uid(),
      profileId,
      name: filename,
      path: ask ? '' : destination,
      source: item.getURL(),
      bytes: 0,
      size: item.getTotalBytes(),
      state: 'progressing',
      started: Date.now(),
    }
    const input =
      !ask && ctx.options.mode === 'browser' && ctx.store.data.settings.tidyDownloads
        ? nameInput(
            basename(destination),
            guest.getTitle(),
            hostOf(guest.getURL()) || hostOf(item.getURL()),
          )
        : undefined
    running.set(data.id, { item, data })
    const report = () => {
      if (item.getSavePath()) {
        data.path = item.getSavePath()
        data.name = basename(data.path)
      }
      data.size = item.getTotalBytes()
      data.bytes = item.getReceivedBytes()
      ctx.library.saveDownload(data)
      broadcast(ctx.store, 'download', data)
      if (!ctx.window.isDestroyed()) {
        const progress = data.state === 'progressing' ? (data.size ? data.bytes / data.size : 2) : -1
        ctx.window.setProgressBar(progress)
      }
    }
    let last = 0
    item.on('updated', (_, state) => {
      const next = item.isPaused() ? 'paused' : state
      if (next === data.state && Date.now() - last < 100) return
      last = Date.now()
      data.state = next
      report()
    })
    item.once('done', (_, state) => {
      data.state = state
      report()
      running.delete(data.id)
      if (state === 'completed' && !ctx.window.isDestroyed())
        send(ctx, 'downloadComplete', { id: data.id, profileId, point })
      if (state === 'completed' && input && data.path === destination && !ctx.window.isDestroyed()) {
        pendingNames.add(data.id)
        void tidyDownload(ctx, data, input)
          .catch(() => {})
          .finally(() => pendingNames.delete(data.id))
      }
    })
    report()
  })
}

const pendingNames = new Set<ID>()
const reversible = new Map<
  ID,
  { ctx: WindowContext; original: string; path: string; stamp: BigIntStats }
>()
const inUse = (path: string) => Array.from(running.values()).some(({ data }) => data.path === path)
function record(ctx: WindowContext, data: Download, path: string) {
  const updated = { ...data, name: basename(path), path }
  ctx.library.saveDownload(updated)
  broadcast(ctx.store, 'download', updated)
}

async function tidyDownload(ctx: WindowContext, data: Download, input: NameInput) {
  const { id, path, profileId } = data
  const valid = () =>
    pendingNames.has(id) &&
    !ctx.window.isDestroyed() &&
    ctx.store.data.settings.tidyDownloads &&
    ctx.store.data.profiles.some((p) => p.id === profileId) &&
    ctx.library.download(id)?.path === path
  const stamp = await fileStamp(path, data.bytes)
  if (!stamp || !valid()) return
  const filename = downloadName(input, await onDevice('filename', input, valid))
  if (!filename || !valid()) return
  const delay = data.started + 2600 - Date.now()
  if (delay > 0) await wait(delay)
  if (!valid()) return
  const result = await moveDownload(path, stamp, filename, valid, inUse)
  if (!result || ctx.library.download(id)?.path !== path) return
  record(ctx, data, result.path)
  if (!result.stamp || ctx.window.isDestroyed()) return
  reversible.set(id, { ctx, original: path, path: result.path, stamp: result.stamp })
  setTimeout(() => reversible.delete(id), 15_000).unref()
  send(ctx, 'downloadRenamed', { id, profileId, original: basename(path), name: basename(result.path) })
}

// Only the initiating window can undo, once. The renderer never specifies
// destination paths and a later download can safely reclaim the old name.
export async function revertDownloadName(ctx: WindowContext, id: ID) {
  const pending = reversible.get(id)
  if (!pending || pending.ctx !== ctx) return false
  reversible.delete(id)
  const { path, original, stamp } = pending
  const data = ctx.library.download(id)
  const valid = () => !ctx.window.isDestroyed() && ctx.library.download(id)?.path === path
  if (!data || !valid()) return false
  const result = await moveDownload(path, stamp, basename(original), valid, inUse, true)
  if (!result || !valid()) return false
  record(ctx, data, result.path)
  return true
}

export async function controlDownload(ctx: WindowContext, id: ID, action: DownloadOp) {
  const data = ctx.library.download(id)
  if (!data) return
  if (['open', 'show', 'drag', 'remove'].includes(action)) pendingNames.delete(id)
  if (action === 'remove') reversible.delete(id)
  const item = running.get(id)?.item
  switch (action) {
    case 'remove':
      if (item) return
      ctx.library.forgetDownload(id)
      broadcast(ctx.store, 'removeDownload', id)
      break
    case 'cancel':
      item?.cancel()
      break
    case 'pause':
      item?.pause()
      break
    case 'resume':
      item?.resume()
      break
    case 'show':
      if (data.path) shell.showItemInFolder(data.path)
      break
    case 'open':
      if (data.state !== 'completed' || !data.path) return
      if (
        /\.(?:exe|app|dmg|pkg|bat|cmd|com|msi|sh|command|desktop|js|mjs|ps1|vbs|run|appimage)$/i.test(
          data.path,
        )
      ) {
        shell.showItemInFolder(data.path)
        return
      }
      if (await shell.openPath(data.path)) shell.showItemInFolder(data.path)
      break
    case 'drag':
      if (data.state === 'completed' && existsSync(data.path))
        ctx.window.webContents.startDrag({ file: data.path, icon: await app.getFileIcon(data.path) })
      break
  }
}

export function cancelPrivateDownloads(ctx: WindowContext) {
  for (const { item, data } of running.values()) {
    if (ctx.store.data.profiles.some((p) => p.id === data.profileId)) item.cancel()
  }
}

// Quick Look providers can stall indefinitely, especially when an iCloud
// item isn't downloaded locally. Fall back to the file icon in that case.
async function withDeadline<T>(job: Promise<T>) {
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => resolve(undefined), 1500)
  })
  try {
    return await Promise.race([job, deadline])
  } finally {
    clearTimeout(timer)
  }
}

// The Library uses a small native file icon. The tray can use Quick
// Look, but invokes it only for the handful of recent files on display.
export async function downloadIcon(ctx: WindowContext, id: ID) {
  const item = ctx.library.download(id)
  if (
    !item?.path ||
    item.state !== 'completed' ||
    !ctx.store.data.profiles.some((p) => p.id === item.profileId)
  )
    return
  try {
    if (!(await lstat(item.path)).isFile()) return
    const image = await withDeadline(app.getFileIcon(item.path, { size: 'normal' }))
    if (image && !image.isEmpty()) return image.toDataURL()
  } catch {
    // Removed files and unavailable providers keep the generic document glyph.
  }
  return undefined
}

// Resolve IDs only through this window's own download store. Never
// generate a preview from a caller-provided filesystem path.
export async function downloadImages(ctx: WindowContext, profileId: ID, ids: ID[], namesOnly = false) {
  if (!ctx.store.data.profiles.some((p) => p.id === profileId)) return []
  const wanted = new Set(ids.slice(0, 32))
  const files = ctx.library
    .downloads()
    .filter((d) => d.profileId === profileId && d.state === 'completed' && wanted.has(d.id) && d.path)
  const result: { id: ID; image?: string }[] = []
  for (const file of files) {
    if (result.length >= 6) break
    const stat = await lstat(file.path).catch(() => undefined)
    if (!stat?.isFile()) continue
    result.push({ id: file.id })
  }
  if (namesOnly) return result
  await Promise.all(
    result.map(async (item) => {
      const file = files.find((f) => f.id === item.id)!
      try {
        if (
          process.platform === 'darwin' &&
          /\.(?:png|jpe?g|gif|heic|webp|avif|mov|mp4|txt|pdf|md|rtf)$/i.test(file.name)
        ) {
          const thumbnail = await withDeadline(
            nativeImage.createThumbnailFromPath(file.path, {
              width: 96,
              height: 96,
            }),
          )
          if (thumbnail && !thumbnail.isEmpty()) {
            item.image = thumbnail.toDataURL()
            return
          }
        }
      } catch {
        /* A thumbnail provider is optional. Use the OS file icon below. */
      }
      try {
        const image = await withDeadline(app.getFileIcon(file.path, { size: 'normal' }))
        if (image && !image.isEmpty()) item.image = image.toDataURL()
      } catch {
        /* The file name and a generic document glyph still work. */
      }
    }),
  )
  return result
}
