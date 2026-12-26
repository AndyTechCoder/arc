import { screen, systemPreferences, type Point, type Size } from 'electron'
import { expandedLittleFrame, littleFrame, littleOrigin, littleSearchFrame } from '../shared/littleFrame'
import { appKit } from './appKit'
import { browserFullScreen } from './fullscreen'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'

const key = 'littleWindowSize'
let lastSize: Size | undefined
function preferredSize(db: LibraryDB) {
  return lastSize ?? db.get<Size | null>(key, null)
}
export function littleBounds(db: LibraryDB, cursor: Point, empty = false) {
  const area = screen.getDisplayNearestPoint(cursor).workArea
  return empty ? littleSearchFrame(area) : littleFrame(area, preferredSize(db))
}

export function observeLittle(ctx: WindowContext) {
  const win = ctx.window
  if (process.platform === 'darwin') {
    win.setAlwaysOnTop(false)
    appKit?.littlePanel(win.getNativeWindowHandle())
  }
  let compact = !ctx.options.url
  let expanding = false
  if (compact) {
    ctx.windowChanged = () => {
      if (!ctx.state.little || win.isDestroyed()) return
      ctx.windowChanged = undefined
      const origin = win.getBounds()
      const area = screen.getDisplayMatching(origin).workArea
      const destination = expandedLittleFrame(area, origin, preferredSize(ctx.library))
      const animate =
        process.platform === 'darwin' &&
        ctx.store.data.settings.animations &&
        !systemPreferences.getAnimationSettings().prefersReducedMotion
      // An automatic transition, including a screen-clipped one, must
      // never replace the user's last deliberate page size.
      expanding = true
      win.setResizable(true)
      win.setBounds(destination, animate)
      compact = false
      const settled = () => {
        expanding = false
        clearTimeout(fallback)
        win.removeListener('resized', settled)
      }
      const fallback = setTimeout(settled, animate ? 750 : 80)
      fallback.unref()
      if (animate) win.once('resized', settled)
    }
  }
  let target: Size | undefined
  let saveTimer: NodeJS.Timeout | undefined
  const save = () => {
    clearTimeout(saveTimer)
    if (target && target === lastSize) ctx.library.put(key, target)
    target = undefined
  }
  // A window that wasn't resized must not overwrite the last deliberate
  // change when several Little Arc windows close together.
  win.on('resize', () => {
    if (
      compact ||
      expanding ||
      win.isDestroyed() ||
      !win.isVisible() ||
      win.isMaximized() ||
      win.isMinimized() ||
      browserFullScreen(ctx) ||
      ctx.nativeFullscreen
    )
      return
    const { width, height } = win.getNormalBounds()
    lastSize = target = { width, height }
    clearTimeout(saveTimer)
    saveTimer = setTimeout(save, 180)
    saveTimer.unref()
  })
  win.on('close', save)
  win.once('closed', () => clearTimeout(saveTimer))
}

export function openLittle(ctx: WindowContext, cursor: Point) {
  const win = ctx.window
  if (
    appKit &&
    ctx.store.data.settings.animations &&
    !systemPreferences.getAnimationSettings().prefersReducedMotion
  ) {
    const { x, y, scale } = littleOrigin(win.getContentBounds(), cursor)
    appKit.littleEntrance(win.getNativeWindowHandle(), x, y, scale)
  }
  win.show()
}
