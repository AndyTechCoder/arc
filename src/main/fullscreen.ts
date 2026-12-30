import electron, { type Display, type Rectangle } from 'electron'
import { appKit } from './appKit'
import { send, type WindowContext } from './windows'

const mac = process.platform === 'darwin'
// Remote desktops can have a Dock yet never complete the asynchronous
// transition. Support the same synchronous presentation there on request.
const inPlace = mac && process.env.ARC_IN_PLACE_FULLSCREEN === '1'
type SavedFrame = { frame: Rectangle; maximized: boolean }
type RestoreFrame = SavedFrame & { display: number }
const presentations = new WeakMap<WindowContext, SavedFrame>()
// Keep AppKit Spaces separate. Entering a Space is asynchronous and the
// request itself doesn't mean the window has changed presentation yet.
const spaces = new WeakMap<WindowContext, RestoreFrame>()
const announce = new WeakMap<WindowContext, boolean>()
const update = new WeakMap<WindowContext, (on: boolean) => void>()

export function presentationFrame(ctx: WindowContext) {
  return presentations.get(ctx) ?? (ctx.nativeFullscreen ? spaces.get(ctx) : undefined)
}

function ordinaryFrame(win: WindowContext['window']): SavedFrame {
  const maximized = win.isMaximized()
  return { frame: maximized ? win.getNormalBounds() : win.getBounds(), maximized }
}

export function frameOnReturn(
  saved: RestoreFrame,
  actual: Rectangle,
  display: Pick<Display, 'id' | 'workArea'>,
) {
  const { frame } = saved
  const area = display.workArea
  // Leave native zoom, monitor moves and newly constrained frames to AppKit.
  if (
    saved.maximized ||
    saved.display !== display.id ||
    frame.x < area.x ||
    frame.y < area.y ||
    frame.x + frame.width > area.x + area.width ||
    frame.y + frame.height > area.y + area.height
  )
    return
  if (
    frame.x !== actual.x ||
    frame.y !== actual.y ||
    frame.width !== actual.width ||
    frame.height !== actual.height
  )
    return frame
  return undefined
}

function restoreSpace(ctx: WindowContext) {
  const saved = spaces.get(ctx)
  if (!saved) return
  spaces.delete(ctx)
  const win = ctx.window
  if (win.isFullScreen() || win.isMinimized()) return
  const actual = win.getBounds()
  const restored = frameOnReturn(saved, actual, electron.screen.getDisplayMatching(actual))
  if (restored) win.setBounds(restored, false)
}

export function browserFullScreen(ctx: WindowContext) {
  return presentations.has(ctx) || ctx.window.isFullScreen()
}

// While activating a window, native focus can come back from a closing
// panel after the OS has released the frame but before "closed" reaches
// Electron. Read everything before changing any application menu item.
export function focusedFrameState(ctx: WindowContext) {
  const win = ctx.window
  try {
    if (win.isDestroyed() || win.webContents.isDestroyed() || !win.isFocused()) return
    return { fullscreen: browserFullScreen(ctx), floating: win.isAlwaysOnTop() }
  } catch (error) {
    if (error instanceof TypeError && error.message === 'Object has been destroyed') return
    throw error
  }
}

export function observeFullScreen(ctx: WindowContext, menuChanged: () => void) {
  const win = ctx.window
  let timer: NodeJS.Timeout | undefined
  const changed = (on: boolean) => {
    clearTimeout(timer)
    if (win.isDestroyed() || !!ctx.nativeFullscreen === on) return
    ctx.nativeFullscreen = on
    if (!on && mac) restoreSpace(ctx)
    if (!on && mac && ctx.options.mode === 'little' && appKit) {
      win.setFullScreenable(false)
      appKit.littlePanel(win.getNativeWindowHandle())
    }
    menuChanged()
    ctx.windowChanged?.()
    // On Mac a green-button Space goes straight to the native event. On
    // other platforms a page can resize its host before the player event.
    const remind = on && (announce.get(ctx) ?? mac)
    announce.delete(ctx)
    send(ctx, 'fullscreen', { active: on, remind })
  }
  update.set(ctx, changed)
  win.on('enter-full-screen', () => changed(true))
  win.on('leave-full-screen', () => changed(false))
  if (!mac) return
  // On a busy WindowServer the style mask can be committed without
  // notifying Electron. Check only after the native resize has settled.
  // Never infer full screen from dimensions, even on a borderless display.
  win.on('resize', () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (!win.isDestroyed()) changed(browserFullScreen(ctx))
    }, 700)
  })
  win.once('closed', () => clearTimeout(timer))
}

export function setBrowserFullScreen(ctx: WindowContext, on: boolean, remind = true) {
  const win = ctx.window
  if (win.isDestroyed() || browserFullScreen(ctx) === on) return
  if (on) announce.set(ctx, remind)
  // With no Dock to create a Space the OS can strand toggleFullScreen
  // mid-transition, preventing both exit and Quit. Stay on this desktop.
  if (mac && (presentations.has(ctx) || (on && (inPlace || appKit?.hasSpaces() === false)))) {
    if (on) {
      presentations.set(ctx, ordinaryFrame(win))
      win.setSimpleFullScreen(true)
      if (!win.isSimpleFullScreen()) presentations.delete(ctx)
    } else {
      const prior = presentations.get(ctx)!
      win.setSimpleFullScreen(false)
      presentations.delete(ctx)
      win.setBounds(prior.frame)
      if (prior.maximized) win.maximize()
    }
    update.get(ctx)?.(browserFullScreen(ctx))
    return
  }
  if (on && mac && ctx.options.mode === 'little' && !win.isFullScreenable()) win.setFullScreenable(true)
  // A Space can return a resized browser to the original welcome frame.
  // Remember the live desktop geometry before AppKit takes over.
  if (on && mac && win.isFullScreenable()) {
    const saved = ordinaryFrame(win)
    spaces.set(ctx, { ...saved, display: electron.screen.getDisplayMatching(saved.frame).id })
  }
  win.setFullScreen(on)
}
