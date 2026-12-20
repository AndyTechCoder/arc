import { screen, systemPreferences, type Point, type Size } from 'electron'
import { littleFrame, littleOrigin } from '../shared/littleFrame'
import { appKit } from './appKit'
import { browserFullScreen } from './fullscreen'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'

const key = 'littleWindowSize'
let lastSize: Size | undefined
export function littleBounds(db: LibraryDB, cursor: Point) {
  return littleFrame(
    screen.getDisplayNearestPoint(cursor).workArea,
    lastSize ?? db.get<Size | null>(key, null),
  )
}

export function observeLittle(ctx: WindowContext) {
  const win = ctx.window
  if (process.platform === 'darwin') {
    win.setAlwaysOnTop(false)
    appKit?.littlePanel(win.getNativeWindowHandle())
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
