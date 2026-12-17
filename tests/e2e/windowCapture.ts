import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import type { JSHandle } from 'playwright'

const run = promisify(execFile)
export const virtualDisplay =
  process.platform === 'linux' &&
  process.env.ARC_TEST_VIRTUAL_SCREEN === '1' &&
  process.env.XAUTHORITY?.includes('/xvfb-run.')
const hostedMac =
  process.platform === 'darwin' &&
  process.env.GITHUB_ACTIONS === 'true' &&
  process.env.RUNNER_ENVIRONMENT === 'github-hosted'

export const nativeCaptureAvailable = !!(virtualDisplay || hostedMac)

// BrowserWindow.capturePage contains the webview embedder but skips
// sibling WebContentsViews. On the disposable test desktop, ask the
// window server for this one window when native pages are present.
// Never request a display capture or fall back to a different window.
export async function captureNative(main: JSHandle<Electron.BrowserWindow>, file: string) {
  if (!nativeCaptureAvailable) return false
  const id = await main.evaluate((w) => {
    if (w.isDestroyed() || !w.isVisible() || !w.contentView.children.some((v) => v.getVisible())) return
    if (process.platform === 'linux') return w.getNativeWindowHandle().readUInt32LE()
    const match = /^window:([1-9]\d*):/.exec(w.getMediaSourceId())
    return match ? Number(match[1]) : undefined
  })
  if (!id || !Number.isSafeInteger(id) || id < 1) return false
  if (hostedMac) await run('screencapture', ['-x', '-o', '-l', String(id), file])
  else await run('import', ['-window', String(id), file])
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
    return await win.evaluate(
      async (w, { x, y }) => {
        const image = await w.capturePage({ x, y, width: 3, height: 3 })
        return Array.from<number>(image.toBitmap().subarray(0, 3)).reverse()
      },
      { x, y },
    )
  } finally {
    await win.dispose()
  }
}
