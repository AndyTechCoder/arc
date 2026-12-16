import { app, dialog, shell, type DownloadItem, type Session, type WebContents } from 'electron'
import { existsSync } from 'node:fs'
import { basename, join, parse } from 'node:path'
import type { DownloadOp } from '../shared/bridge'
import type { Download, ID } from '../shared/types'
import { uid } from '../shared/workspace'
import { broadcast, fromGuest, type WindowContext } from './windows'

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

export function listenForDownloads(ses: Session, profileId: ID) {
  ses.on('will-download', (event, item, guest: WebContents) => {
    const ctx = fromGuest(guest)
    if (!ctx) {
      event.preventDefault()
      return
    }
    const filename = item.getFilename()
    const destination = availablePath(downloadsDirectory(ctx, profileId), filename)
    const ask =
      ctx.store.data.profiles.find((p) => p.id === profileId)?.askDownload ??
      ctx.store.data.settings.askDownload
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
