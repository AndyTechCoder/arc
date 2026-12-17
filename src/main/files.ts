import { app, clipboard, ShareMenu, ClipboardItem, dialog, nativeImage, protocol, shell } from 'electron'
import { readFile, stat, writeFile, unlink, mkdir } from 'node:fs/promises'
import { unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Requests } from '../shared/bridge'
import { localPreview } from './libraryMedia'
import { appKit } from './appKit'
import { uid } from '../shared/workspace'
import type { WindowContext } from './windows'

function mediaPath(id: string) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw Error('Invalid media reference')
  return join(app.getPath('userData'), 'Captures', id + '.png')
}

export function startMediaProtocol() {
  protocol.handle('arc-media', async (req) => {
    try {
      const url = new URL(req.url)
      if (url.hostname === 'local') return await localPreview(req, url)
      const { hostname } = url
      const data = await readFile(mediaPath(hostname))
      return new Response(new Uint8Array(data), {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'image/png',
          'Cache-Control': 'private, no-store',
        },
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}

export async function saveFile(ctx: WindowContext, { name, data }: Requests['saveFile'][0]) {
  const result = await dialog.showSaveDialog(ctx.window, { defaultPath: basename(name) })
  if (!result.filePath || result.canceled) return false
  await writeFile(result.filePath, data, { mode: 0o600 })
  return true
}

export async function importFile(ctx: WindowContext) {
  const { filePaths, canceled } = await dialog.showOpenDialog(ctx.window, {
    title: 'Import Spaces or Bookmarks',
    filters: [
      { name: 'Arc Export, Bookmarks or Sidebar', extensions: ['md', 'html', 'htm', 'json', 'bak'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  })
  if (canceled || !filePaths.length) return null
  const filename = filePaths[0]
  if ((await stat(filename)).size > 40_000_000) throw Error('This file is larger than 40 MB.')
  return { name: basename(filename), text: await readFile(filename, 'utf8') }
}

export async function capture(ctx: WindowContext, { image, copy, store }: Requests['capture'][0]) {
  const shot = nativeImage.createFromDataURL(image)
  if (shot.isEmpty()) throw Error('Empty capture')
  if (copy)
    await clipboard.write([
      new ClipboardItem({
        'image/png': new Blob([new Uint8Array(shot.toPNG())], { type: 'image/png' }),
      }),
    ])
  const id = uid()
  if (store && ctx.options.mode !== 'incognito') {
    await mkdir(join(app.getPath('userData'), 'Captures'), { recursive: true })
    await writeFile(mediaPath(id), shot.toPNG(), { mode: 0o600 })
  }
  return id
}

export async function shareCapture(
  ctx: WindowContext,
  { image, point, message }: Requests['shareCapture'][0],
) {
  if (process.platform !== 'darwin') return
  const shot = nativeImage.createFromDataURL(image)
  if (shot.isEmpty()) throw Error('Empty capture')
  if (message && ctx.window.isFocused() && appKit?.composeImage(shot.toPNG())) return
  const file = join(app.getPath('temp'), 'Capture-' + uid() + '.png')
  await writeFile(file, shot.toPNG(), { mode: 0o600, flag: 'wx' })
  const cleanup = () => {
    void unlink(file).catch(() => {})
  }
  const quit = () => {
    try {
      unlinkSync(file)
    } catch {
      /* The temporary file may have been moved. */
    }
  }
  app.once('will-quit', quit)
  setTimeout(() => {
    app.off('will-quit', quit)
    cleanup()
  }, 300_000).unref()
  new ShareMenu({ filePaths: [file] }).popup({
    window: ctx.window,
    x: Math.round(point.x),
    y: Math.round(point.y),
  })
}

export async function mediaAction(ctx: WindowContext, { id, op }: Requests['media'][0]) {
  const media = ctx.store.data.media.find((m) => m.id === id)
  if (!media) return
  const path = mediaPath(id)
  switch (op) {
    case 'copy':
      await clipboard.write([
        new ClipboardItem({
          'image/png': new Blob([new Uint8Array(await readFile(path))], { type: 'image/png' }),
        }),
      ])
      break
    case 'open':
      await shell.openPath(path)
      break
    case 'show':
      shell.showItemInFolder(path)
      break
    case 'save':
      await saveFile(ctx, { name: media.name + '.png', data: await readFile(path) })
      break
    case 'remove':
      await unlink(path).catch(() => {})
      break
    case 'drag':
      ctx.window.webContents.startDrag({
        file: path,
        icon: nativeImage.createFromPath(path).resize({ width: 112 }),
      })
      break
  }
}

export async function clearProfileMedia(ctx: WindowContext, profileId: string) {
  const { docs, media } = ctx.store.data
  const remove = new Set<string>()
  const keep = new Set<string>()
  const files = (owner: string) => (owner === profileId ? remove : keep)
  for (const item of media) files(item.profileId).add(item.id)
  for (const doc of Object.values(docs)) {
    if (doc.type !== 'easel') continue
    for (const item of doc.objects) {
      for (const reference of [item.href, item.image, item.favicon]) {
        const match = reference?.match(/^arc-media:\/\/([0-9a-f-]{36})\/?$/i)
        if (match) files(doc.profileId).add(match[1])
      }
    }
  }
  for (const id of remove) {
    if (keep.has(id)) continue
    try {
      await unlink(mediaPath(id))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
}

export async function easelPicture(ctx: WindowContext, { doc, ref }: Requests['easelPicture'][0]) {
  const board = ctx.store.data.docs[doc]
  if (board?.type !== 'easel' || ctx.options.mode !== 'browser') return null
  const id = /^arc-media:\/\/([a-f0-9-]{36})\/?$/i.exec(ref)?.[1]
  if (!id || !board.objects.some((o) => o.href === ref || o.image === ref || o.favicon === ref))
    return null
  try {
    return new Uint8Array(await readFile(mediaPath(id)))
  } catch {
    return null
  }
}
