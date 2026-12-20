import type { Rectangle } from 'electron'
import { appKit } from './appKit'
import { send, type WindowContext } from './windows'

const mac = process.platform === 'darwin'
// Remote desktops can have a Dock yet never complete the asynchronous
// transition. Support the same synchronous presentation there on request.
const inPlace = mac && process.env.ARC_IN_PLACE_FULLSCREEN === '1'
const presentations = new WeakMap<WindowContext, { frame: Rectangle; maximized: boolean }>()
const update = new WeakMap<WindowContext, (on: boolean) => void>()

export function presentationFrame(ctx: WindowContext) {
  return presentations.get(ctx)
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
    if (!on && mac && ctx.options.mode === 'little' && appKit) {
      win.setFullScreenable(false)
      appKit.littlePanel(win.getNativeWindowHandle())
    }
    menuChanged()
    ctx.windowChanged?.()
    send(ctx, 'fullscreen', on)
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

export function setBrowserFullScreen(ctx: WindowContext, on: boolean) {
  const win = ctx.window
  if (win.isDestroyed() || browserFullScreen(ctx) === on) return
  // With no Dock to create a Space the OS can strand toggleFullScreen
  // mid-transition, preventing both exit and Quit. Stay on this desktop.
  if (mac && (presentations.has(ctx) || (on && (inPlace || appKit?.hasSpaces() === false)))) {
    if (on) {
      presentations.set(ctx, { frame: win.getNormalBounds(), maximized: win.isMaximized() })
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
  win.setFullScreen(on)
}
