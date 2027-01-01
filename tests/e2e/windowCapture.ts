import { execFile } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { join } from 'node:path'
import type { JSHandle, Page } from 'playwright'

const run = promisify(execFile)
export const virtualDisplay =
  process.platform === 'linux' &&
  process.env.ARC_TEST_VIRTUAL_SCREEN === '1' &&
  process.env.XAUTHORITY?.includes('/xvfb-run.')
export const hostedMac =
  process.platform === 'darwin' &&
  process.env.GITHUB_ACTIONS === 'true' &&
  process.env.RUNNER_ENVIRONMENT === 'github-hosted'

export let nativeCaptureAvailable = !!(virtualDisplay || hostedMac)

// BrowserWindow.capturePage contains the webview embedder but skips
// sibling WebContentsViews. On the disposable test desktop, ask the
// window server for this one window when native pages are present.
// Never request a display capture or fall back to a different window.
export async function captureNative(
  main: JSHandle<Electron.BrowserWindow>,
  file: string,
  includeFrame = false,
) {
  if (!nativeCaptureAvailable) return false
  const windowID = () =>
    main.evaluate((w, includeFrame) => {
      if (w.isDestroyed() || !w.isVisible()) return
      if (!includeFrame && !w.contentView.children.some((v) => v.getVisible())) return
      if (process.platform === 'linux') return w.getNativeWindowHandle().readUInt32LE()
      const match = /^window:([1-9]\d*):/.exec(w.getMediaSourceId())
      return match ? Number(match[1]) : undefined
    }, includeFrame)
  const id = await windowID()
  if (!id || !Number.isSafeInteger(id) || id < 1) return false
  if (hostedMac) {
    const capture = () => run('screencapture', ['-x', '-o', '-l', String(id), file])
    try {
      await capture()
    } catch (error) {
      // WindowServer can briefly lack a backing image for a newly
      // shown panel. Retry once, only for this exact visible window.
      const { stderr } = error as { stderr?: string }
      if (!stderr?.includes('could not create image from window')) throw error
      await delay(80)
      if ((await windowID()) !== id) throw error
      console.warn('Retrying capture of the same visible window', id)
      await capture()
    }
  } else {
    try {
      // Xvfb gives us the sRGB bytes from our --force-color-profile=srgb
      // launch. ImageMagick 6 tags these with an approximate 2.2 curve,
      // which nativeImage then converts again (35,29,10 becomes 30,23,3).
      // Keep the pixels unchanged and leave the extra PNG metadata out.
      await run('import', ['-window', String(id), '-strip', file])
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      // Other Xvfb installations may have no ImageMagick. Run the same
      // assertions against renderer layers in that case.
      nativeCaptureAvailable = false
      return false
    }
  }
  return true
}

export async function windowPixel(d: import('./browser').Desktop, x: number, y: number) {
  const win = await d.app.browserWindow(d.page)
  try {
    const file = join(d.profile, 'canvas.png')
    if (await captureNative(win, file)) {
      const [width, height] = await win.evaluate((w) => w.getContentSize())
      return await d.app.evaluate(
        ({ nativeImage }, { file, width, height, x, y }) => {
          const image = nativeImage.createFromPath(file)
          const size = image.getSize()
          const pixel = image.crop({
            x: Math.round((x * size.width) / width),
            y: Math.round((y * size.height) / height),
            width: 3,
            height: 3,
          })
          return Array.from<number>(pixel.toBitmap().subarray(0, 3)).reverse()
        },
        { file, width, height, x, y },
      )
    }
    const frame = await captureViews(d.page, win, { x, y })
    return await d.app.evaluate(
      ({ nativeImage }, frame) =>
        Array.from<number>(nativeImage.createFromDataURL(frame).toBitmap().subarray(0, 3)).reverse(),
      frame,
    )
  } finally {
    await win.dispose()
  }
}

// For local runs without a disposable display, read only this test app's
// renderers. Preserve the order and clip rectangles of the visible views.
// The hosted tests above still check final composition in the window server.
export async function captureViews(
  page: Page,
  main: JSHandle<Electron.BrowserWindow>,
  point?: Electron.Point,
) {
  const result = await main.evaluate(async (win, point) => {
    const [width, height] = win.getContentSize()
    const active = win.contentView.children.filter((v) => v.getVisible())
    if (active.length < 2) {
      const frame = await win.capturePage(point ? { ...point, width: 3, height: 3 } : undefined)
      return { image: frame.toDataURL() }
    }
    const layers = await Promise.all(
      active.map(async (surface) => {
        const clip = surface.getBounds()
        if (clip.width <= 1 || clip.height <= 1) return
        if (
          point &&
          (point.x < clip.x ||
            point.y < clip.y ||
            point.x >= clip.x + clip.width ||
            point.y >= clip.y + clip.height)
        )
          return
        const widget = 'webContents' in surface ? surface : surface.children[0]
        if (!widget?.getVisible()) return
        const wc = (widget as Electron.WebContentsView).webContents
        if (!wc || wc.isDestroyed()) return
        const box = widget.getBounds()
        if (widget !== surface) {
          box.x += clip.x
          box.y += clip.y
        }
        const frame = await wc.capturePage()
        if (frame.isEmpty()) return
        return { box, clip, id: wc.id, src: frame.toDataURL() }
      }),
    )
    return { width, height, layers }
  }, point)
  if (result.image !== undefined) return result.image
  return page.evaluate(
    async ({ result, point }) => {
      const canvas = document.createElement('canvas')
      const scale = point ? 1 : devicePixelRatio
      canvas.width = point ? 3 : result.width! * scale
      canvas.height = point ? 3 : result.height! * scale
      const ctx = canvas.getContext('2d')!
      ctx.scale(scale, scale)
      if (point) ctx.translate(-point.x, -point.y)
      for (const layer of result.layers!) {
        if (!layer) continue
        const { id, box, clip, src } = layer
        const element = document.querySelector('webview[data-guest-id="' + id + '"]')
        let radius = 0
        if (element?.parentElement) {
          const border = element.closest('.page-frame')?.matches('.split.active,[data-sharing]') ? 2 : 0
          radius = Math.max(
            1,
            parseFloat(getComputedStyle(element.parentElement).borderBottomLeftRadius) - border,
          )
        }
        const image = new Image()
        image.src = src
        await image.decode()
        ctx.save()
        ctx.beginPath()
        ctx.roundRect(clip.x, clip.y, clip.width, clip.height, radius)
        ctx.clip()
        ctx.drawImage(image, box.x, box.y, box.width, box.height)
        ctx.restore()
      }
      return canvas.toDataURL()
    },
    { result, point },
  )
}
