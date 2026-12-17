import { app, clipboard, dialog, nativeImage, shell } from 'electron'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import type { MediaRequest, LibraryMedia } from '../shared/libraryMedia'
import { appKit } from './appKit'
import { MediaIndex, mediaRange } from './mediaIndex'
import { send, windows, type WindowContext } from './windows'

let index: MediaIndex | undefined
const eligible = (ctx: WindowContext) => ctx.options.mode === 'browser' || ctx.options.mode === 'blank'
function catalog() {
  if (index) return index
  const home = app.getPath('userData')
  const isolated = !app.isPackaged && !!process.env.ARC_TEST_PROFILE
  index = new MediaIndex(
    home,
    {
      folders: () =>
        isolated
          ? {
              documents: join(home, 'Documents'),
              desktop: join(home, 'Desktop'),
              downloads: join(home, 'Downloads'),
              screenshots: join(home, 'Screenshots'),
            }
          : {
              documents: app.getPath('documents'),
              desktop: app.getPath('desktop'),
              downloads: app.getPath('downloads'),
              screenshots: appKit?.screenshotFolder(),
            },
      isScreenshot: appKit?.isScreenshot,
    },
    () => {
      for (const ctx of windows.values()) if (eligible(ctx)) send(ctx, 'libraryMediaChanged', undefined)
    },
  )
  app.once('will-quit', () => index?.close())
  return index
}

async function requireMedia(id: string) {
  const { handle, path } = await catalog().file(id)
  await handle.close()
  if (!catalog().current(id, path)) throw Error('This item is no longer shared with the Library.')
  return path
}

export async function libraryMedia(ctx: WindowContext, request: MediaRequest): Promise<LibraryMedia> {
  if (!eligible(ctx)) throw Error('Open Media in a regular window.')
  const local = catalog()
  switch (request.op) {
    case 'read':
      return local.read()
    case 'show':
    case 'stop':
      local.enable(request.op === 'show')
      break
    case 'toggle':
      local.toggle(request.source)
      break
    case 'resetHidden':
      local.clearHidden()
      break
    case 'hide':
      local.hide(request.id)
      break
    case 'copy': {
      const path = await requireMedia(request.id)
      if (!appKit?.copyFile(path)) await clipboard.writeText(path)
      break
    }
    case 'open': {
      const message = await shell.openPath(await requireMedia(request.id))
      if (message) throw Error('Could not open this file.')
      break
    }
    case 'showInFolder':
      shell.showItemInFolder(await requireMedia(request.id))
      break
    case 'drag': {
      const path = await requireMedia(request.id)
      const icon = await app.getFileIcon(path, { size: 'large' })
      if (!ctx.window.isDestroyed())
        ctx.window.webContents.startDrag({ file: await requireMedia(request.id), icon })
      break
    }
    case 'trash': {
      const path = await requireMedia(request.id)
      const { response } = await dialog.showMessageBox(ctx.window, {
        type: 'warning',
        message: 'Move “' + basename(path) + '” to the Trash?',
        detail:
          'This moves the original file on your computer. Choose Hide from Arc to keep the file where it is.',
        buttons: ['Cancel', 'Move to Trash'],
        defaultId: 0,
        cancelId: 0,
      })
      if (response === 1 && !ctx.window.isDestroyed()) {
        await shell.trashItem(await requireMedia(request.id))
        return local.read(true)
      }
      break
    }
    default:
      throw Error('Unknown Media action.')
  }
  return local.read()
}

const mediaHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
}
// Registered on the trusted interface session only. File URLs, filenames,
// and persistent tokens never cross into page partitions.
export async function localPreview(req: Request, url: URL) {
  const match = url.pathname.match(/^\/([0-9a-f-]{36})(\/thumbnail)?$/)
  if (!match || !index || !['GET', 'HEAD'].includes(req.method))
    return new Response(null, { status: 404 })
  const [, id, small] = match
  const { handle, path, mime, size, signal } = await index.file(id)
  let streaming = false
  try {
    if (process.platform === 'darwin' && (small || mime === 'image/heic' || mime === 'image/heif')) {
      const side = small ? 320 : 2560
      const image = await nativeImage
        .createThumbnailFromPath(path, { width: side, height: side })
        .catch(() => undefined)
      if (signal.aborted || !index.current(id, path)) return new Response(null, { status: 404 })
      if (image && !image.isEmpty())
        return new Response(new Uint8Array(image.toPNG()), {
          headers: { ...mediaHeaders, 'Content-Type': 'image/png' },
        })
    }
    const part = mediaRange(req.headers.get('range'), size)
    if (!part)
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
    const { start, end, status } = part
    const headers = new Headers({
      ...mediaHeaders,
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
    })
    if (status === 206) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    if (req.method === 'HEAD') return new Response(null, { status, headers })
    const reader = handle.createReadStream({ start, end, signal: AbortSignal.any([req.signal, signal]) })
    streaming = true
    return new Response(Readable.toWeb(reader) as ReadableStream<Uint8Array>, { headers, status })
  } finally {
    if (!streaming) await handle.close()
  }
}
