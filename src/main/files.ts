import { app, clipboard, ShareMenu, ClipboardItem, dialog, nativeImage, protocol, shell } from 'electron'
import { open, readFile, stat, writeFile, unlink, mkdir } from 'node:fs/promises'
import { constants, unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Requests, ImportFile } from '../shared/bridge'
import { trayDragImage } from './trayDrag'
import { openMedia } from './openMedia'
import { cancelArchiveImport, previewArchive } from './archiveImport'
import { previewChoices, cancelChoiceImport } from './commandImport'
import { previewSettings, cancelSettings } from './preferenceImport'
import { maxPreferencesSize } from './preferenceReader'
import { localPreview } from './libraryMedia'
import { appKit } from './appKit'
import { profileFor, uid } from '../shared/workspace'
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
      if (req.method !== 'GET' && req.method !== 'HEAD') return new Response(null, { status: 405 })
      if (!['', '/', '/thumbnail'].includes(url.pathname)) return new Response(null, { status: 404 })
      const handle = await open(
        mediaPath(url.hostname),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      )
      try {
        if (!(await handle.stat()).isFile()) return new Response(null, { status: 404 })
        const headers = {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': 'image/png',
          'Cache-Control': 'private, no-store',
        }
        if (req.method === 'HEAD') return new Response(null, { headers })
        // AppKit reads a duplicate with pread. If Image I/O declines this
        // image, read from the same file without opening its path again.
        const preview =
          url.pathname === '/thumbnail' ? await appKit?.imagePreview?.(handle.fd, 320) : undefined
        const data = preview?.length ? preview : await handle.readFile()
        return new Response(new Uint8Array(data), { headers })
      } finally {
        await handle.close()
      }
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

export async function importFile(ctx: WindowContext): Promise<ImportFile | null> {
  const regular = ctx.options.mode === 'browser'
  const { filePaths, canceled } = await dialog.showOpenDialog(ctx.window, {
    title: regular ? 'Import Spaces, Bookmarks or Settings' : 'Import Spaces or Bookmarks',
    filters: [
      {
        name: regular ? 'Arc Data and Bookmarks' : 'Arc Export, Bookmarks or Sidebar',
        extensions: ['md', 'html', 'htm', 'json', 'bak', ...(regular ? ['plist'] : [])],
      },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  })
  if (canceled || !filePaths.length) return null
  const filename = filePaths[0]
  cancelSettings(ctx)
  cancelChoiceImport(ctx)
  cancelArchiveImport(ctx)
  const name = basename(filename)
  const plist = /\.plist$/i.test(name)
  const info = await stat(filename)
  if (!info.isFile()) throw Error('Choose a regular file.')
  if (plist && info.size > maxPreferencesSize) throw Error('Choose a preferences file up to 8 MB.')
  if (info.size > 40_000_000) throw Error('This file is larger than 40 MB.')
  const data = await readFile(filename)
  const header = data.toString('utf8', 0, 1024)
  if (plist || header.startsWith('bplist') || /<plist[\s>]/i.test(header))
    return { name, text: '', preferences: previewSettings(ctx, data) }
  if (
    /^StorableCommandBarAdditionalRanking(?:[.\s_-]|$)/i.test(name) ||
    /"dataByProfile"\s*:/.test(header)
  )
    return { name, text: '', choices: await previewChoices(ctx, data) }
  if (
    /^StorableArchiveItems(?:[.\s_-]|$)/i.test(name) ||
    (/"items"\s*:\s*\[/.test(header) &&
      /"(?:sidebarItem|archivedAt)"\s*:/.test(header) &&
      !/"containers"\s*:/.test(header))
  )
    return { name, text: '', archive: await previewArchive(ctx, data) }
  return { name, text: data.toString('utf8') }
}

export async function copyPortrait(_ctx: WindowContext, bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 45 || bytes.byteLength > 128 * 1024 * 1024)
    throw Error('Invalid portrait size.')
  const png = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = png.readUInt32BE(16),
    height = png.readUInt32BE(20)
  if (
    png.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452' ||
    png.toString('hex', png.length - 12) !== '0000000049454e44ae426082' ||
    !width ||
    !height ||
    width > 5088 ||
    height > 16000 ||
    width * height > 32_020_000
  )
    throw Error('Invalid portrait image.')
  if (appKit?.copyPortrait(png)) return
  await clipboard.write([
    new ClipboardItem({ 'image/png': new Blob([new Uint8Array(bytes)], { type: 'image/png' }) }),
  ])
}

export async function capture(
  ctx: WindowContext,
  { image, copy, store, autoProfile }: Requests['capture'][0],
) {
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
    if (autoProfile !== undefined) {
      // A preference change may have reached the store while the Capture
      // menu was finishing in another window.
      const data = ctx.store.data
      const space = data.spaces.find((s) => s.id === ctx.state.spaceId)
      if (
        !space ||
        data.settings.saveCaptureToLibrary !== true ||
        profileFor(data, space, ctx.options).id !== autoProfile
      )
        throw Error('This Profile is no longer saving Captures automatically.')
    }
    await writeFile(mediaPath(id), shot.toPNG(), { mode: 0o600, flag: 'wx' })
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

export async function mediaAction(ctx: WindowContext, { id, op, trayOrder }: Requests['media'][0]) {
  if (ctx.options.mode !== 'browser' && ctx.options.mode !== 'blank') return
  const current = () => {
    const data = ctx.store.data
    const space = data.spaces.find((s) => s.id === ctx.state.spaceId)
    return space && data.media.find((m) => m.id === id && m.profileId === space.profileId)
  }
  const media = current()
  if (!media) return
  const path = mediaPath(id)
  switch (op) {
    case 'airdrop':
    case 'message': {
      if (process.platform !== 'darwin') return
      const png = await readFile(path)
      if (!current() || ctx.window.isDestroyed() || !ctx.window.isFocused()) return
      if (!appKit?.composeImage(png, op === 'airdrop'))
        throw Error(
          op === 'airdrop'
            ? 'AirDrop is unavailable on this Mac.'
            : 'Messages is unavailable on this Mac.',
        )
      break
    }
    case 'copy':
      await clipboard.write([
        new ClipboardItem({
          'image/png': new Blob([new Uint8Array(await readFile(path))], { type: 'image/png' }),
        }),
      ])
      break
    case 'viewer':
      await openMedia(path)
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
    case 'drag': {
      const row = await trayDragImage(ctx, trayOrder)
      if (!current() || ctx.window.isDestroyed()) return
      ctx.window.webContents.startDrag({
        file: path,
        icon: row ?? nativeImage.createFromPath(path).resize({ width: 112 }),
      })
      break
    }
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
