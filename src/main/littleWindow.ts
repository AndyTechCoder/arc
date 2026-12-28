import { screen, systemPreferences, type Point } from 'electron'
import { expandedLittleFrame, littleFrame, littleOrigin, littleSearchFrame } from '../shared/littleFrame'
import { webUIEntry } from '../shared/webUI'
import { appKit } from './appKit'
import { browserFullScreen } from './fullscreen'
import { deferLittleSize, preferredLittleSize } from './littleSize'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'

export function littleBounds(db: LibraryDB, cursor: Point, empty = false) {
  const area = screen.getDisplayNearestPoint(cursor).workArea
  return empty ? littleSearchFrame(area) : littleFrame(area, preferredLittleSize(db))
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
      const destination = expandedLittleFrame(area, origin, preferredLittleSize(ctx.library))
      // Opening History from the search card replaces the frame in a
      // single step. Lay out the built-in page at its final width so its
      // header never crosses the compact breakpoint during a resize.
      const animate =
        process.platform === 'darwin' &&
        !webUIEntry(ctx.state.little.url) &&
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
  let flush: (() => void) | undefined
  let saveTimer: NodeJS.Timeout | undefined
  const save = () => {
    clearTimeout(saveTimer)
    flush?.()
    flush = undefined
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
    flush = deferLittleSize(ctx.library, { width, height })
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
