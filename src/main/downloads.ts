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
    })
    report()
  })
}

export async function controlDownload(ctx: WindowContext, id: ID, action: DownloadOp) {
  const data = ctx.library.downloads().find((d) => d.id === id)
  if (!data) return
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
