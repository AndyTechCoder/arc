import { askApplication } from './browserQuestions'
import { app, clipboard, shell } from 'electron'
import { basename, join } from 'node:path'
import { dragFileIcon } from './fileIcons'
import { trayDragImage } from './trayDrag'
import { byteStream } from './byteStream'
import type { MediaRequest, LibraryMedia } from '../shared/libraryMedia'
import { appKit } from './appKit'
import { openMedia } from './openMedia'
import { applyMediaExclusions } from './arcSwitch/receipts'
import { MediaIndex } from './mediaIndex'
import { send, windows, type WindowContext } from './windows'

let index: MediaIndex | undefined
// A dismissal belongs to this launch. It must not enumerate folders or
// alter the permission choices shared by regular and blank windows.
let introductionHidden = false
function changed() {
  for (const ctx of windows.values()) if (eligible(ctx)) send(ctx, 'libraryMediaChanged', undefined)
}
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
    changed,
  )
  app.once('will-quit', () => index?.close())
  return index
}

export function listedScreenshots() {
  return index?.screenshotPaths() ?? []
}

async function requireMedia(id: string) {
  const { handle, path } = await catalog().file(id)
  await handle.close()
  if (!catalog().current(id, path)) throw Error('This item is no longer shared with the Library.')
  return path
}

export function mediaCatalog(ctx: WindowContext) {
  if (!eligible(ctx)) throw Error('Open Media in a regular window.')
  const local = catalog()
  applyMediaExclusions(ctx.library, (sources, paths) => local.exclude(sources, paths))
  return local
}

export async function libraryMedia(ctx: WindowContext, request: MediaRequest): Promise<LibraryMedia> {
  const local = mediaCatalog(ctx)
  switch (request.op) {
    case 'read':
      break
    case 'dismissIntro':
    case 'learnMore':
      introductionHidden = request.op === 'dismissIntro'
      changed()
      break
    case 'show':
    case 'stop':
      introductionHidden = false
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
    case 'viewer': {
      const path = await requireMedia(request.id)
      await openMedia(path, /\.(mov|mp4|m4v|webm)$/i.test(path))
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
      const icon = (await trayDragImage(ctx, request.trayOrder)) ?? (await dragFileIcon(path))
      if (icon && !ctx.window.isDestroyed())
        ctx.window.webContents.startDrag({ file: await requireMedia(request.id), icon })
      break
    }
    case 'trash': {
      const path = await requireMedia(request.id)
      const { response } = await askApplication(ctx.window, {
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
  const media = await local.read()
  return introductionHidden && !media.enabled ? { ...media, introductionHidden } : media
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
    const heif = mime === 'image/heic' || mime === 'image/heif'
    if (appKit && mime.startsWith('image/') && (small || heif)) {
      const image = await appKit.imagePreview(handle.fd, small ? 320 : 2560)
      if (signal.aborted || req.signal.aborted || !index.current(id, path))
        return new Response(null, { status: 404 })
      if (image?.length)
        return new Response(req.method === 'HEAD' ? null : new Uint8Array(image), {
          headers: {
            ...mediaHeaders,
            'Content-Type': 'image/png',
            'Content-Length': String(image.length),
          },
        })
    }
    streaming = true
    return byteStream(req, handle, size, mime, mediaHeaders, signal)
  } finally {
    if (!streaming) await handle.close()
  }
}
