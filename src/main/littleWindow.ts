import { screen, systemPreferences, type Point } from 'electron'
import { expandedLittleFrame, littleFrame, littleOrigin, littleSearchFrame } from '../shared/littleFrame'
import { appKit } from './appKit'
import { browserFullScreen } from './fullscreen'
import { sheetActive } from './sheets'
import { deferLittleSize, preferredLittleSize } from './littleSize'
import type { LibraryDB } from './storage'
import type { WindowContext } from './windows'

export function littleBounds(db: LibraryDB, cursor: Point, empty = false) {
  const area = screen.getDisplayNearestPoint(cursor).workArea
  return empty ? littleSearchFrame(area) : littleFrame(area, preferredLittleSize(db))
}

// The ⌥⌘N card can go away while another window becomes key. Once a
// page opens it must survive that focus change, even part way through
// the fade. Direct application shutdown still closes the panel normally.
function watchSearchCard(ctx: WindowContext) {
  const win = ctx.window
  let timer: NodeJS.Timeout | undefined
  let fading = false
  let requested = false
  function cancel() {
    clearTimeout(timer)
    timer = undefined
    requested = false
    if (fading && !win.isDestroyed()) win.setOpacity(1)
    fading = false
  }
  function dismiss() {
    if (win.isDestroyed() || ctx.state.little || (!requested && (win.isFocused() || sheetActive(ctx))))
      return cancel()
    if (
      process.platform !== 'darwin' ||
      sheetActive(ctx) ||
      !ctx.store.data.settings.animations ||
      systemPreferences.getAnimationSettings().prefersReducedMotion
    )
      return win.close()
    const start = performance.now()
    fading = true
    function tick() {
      if (win.isDestroyed() || ctx.state.little || sheetActive(ctx)) return cancel()
      const progress = (performance.now() - start) / 190
      if (progress >= 1) {
        // A cancelled close (for example a new sheet) must leave a
        // visible, usable card.
        timer = setTimeout(cancel, 100).unref()
        win.setOpacity(0)
        win.close()
        return
      }
      win.setOpacity(1 - progress)
      timer = setTimeout(tick, 8).unref()
    }
    tick()
  }
  const blurred = () => {
    // Defer a transient FocusOut while opening or handling a selection.
    if (!timer && win.isVisible()) timer = setTimeout(dismiss, 160).unref()
  }
  const focused = () => {
    if (!requested) cancel()
  }
  ctx.dismissLittleSearch = () => {
    requested = true
    if (!timer) dismiss()
  }
  win.on('blur', blurred)
  win.on('focus', focused)
  win.once('closed', cancel)
  return () => {
    ctx.dismissLittleSearch = undefined
    win.removeListener('blur', blurred)
    win.removeListener('focus', focused)
    win.removeListener('closed', cancel)
    cancel()
  }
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
    const stopSearch = watchSearchCard(ctx)
    ctx.windowChanged = () => {
      if (!ctx.state.little || win.isDestroyed()) return
      ctx.windowChanged = undefined
      stopSearch()
      const origin = win.getBounds()
      const area = screen.getDisplayMatching(origin).workArea
      const destination = expandedLittleFrame(area, origin, preferredLittleSize(ctx.library))
      // Both a site and History replace the card in a single frame.
      // Keep that automatic size out of the user's saved window size.
      expanding = true
      win.setResizable(true)
      win.setBounds(destination)
      compact = false
      setTimeout(() => {
        expanding = false
      }, 80).unref()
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
    const search = !ctx.options.url && !ctx.state.little
    const { x, y, scale } = littleOrigin(win.getContentBounds(), cursor, search)
    appKit.littleEntrance(win.getNativeWindowHandle(), x, y, scale, search)
  }
  win.show()
}
