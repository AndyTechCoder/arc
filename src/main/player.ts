import { whenMainCommit, whenDestroyed, whenMoved } from './windows'
import type { Rectangle, WebContents } from 'electron'
import type { WindowContext } from './windows'
import { browserFullScreen, presentationFrame } from './fullscreen'

type Player = {
  guest: WebContents
  priorFullscreen: boolean
  prior?: { frame: Rectangle; maximized: boolean }
}
const current = new WeakMap<WindowContext, Player>()
const mac = process.platform === 'darwin'

// A browser window can already occupy a macOS Space before a page asks for
// full screen. Save the browser's geometry, never the temporary player.
export function browserGeometry(ctx: WindowContext) {
  const player = current.get(ctx)
  const win = ctx.window
  const prior = player?.prior ?? presentationFrame(ctx)
  return {
    frame: prior?.frame ?? win.getNormalBounds(),
    maximized: prior?.maximized ?? win.isMaximized(),
    fullscreen: player?.priorFullscreen ?? browserFullScreen(ctx),
  }
}

export function playingFullScreen(ctx: WindowContext) {
  return current.has(ctx)
}

export function watchPlayer(ctx: WindowContext, guest: WebContents) {
  let win = ctx.window
  guest.on('enter-html-full-screen', () => {
    if (win.isDestroyed()) return
    const previous = current.get(ctx)
    const priorFullscreen = previous?.priorFullscreen ?? !!ctx.nativeFullscreen
    const player: Player = { guest, priorFullscreen, prior: previous?.prior }
    current.set(ctx, player)
    // Electron mirrors guest full screen into the host webContents.
    // When both request a Cocoa transition, Chromium can still report
    // "fullscreen pending" after the element exits. Keep the browser in
    // its own Space and use the synchronous video presentation on macOS.
    if (mac && !priorFullscreen && !win.isFullScreen() && !win.isSimpleFullScreen()) {
      player.prior = { frame: win.getNormalBounds(), maximized: win.isMaximized() }
      win.setSimpleFullScreen(true)
    }
  })
  const clear = () => {
    const player = current.get(ctx)
    if (player?.guest !== guest) return
    current.delete(ctx)
    if (player.prior && !win.isDestroyed() && win.isSimpleFullScreen()) win.setSimpleFullScreen(false)
  }
  whenMoved(guest, (next) => {
    clear()
    ctx = next
    win = ctx.window
  })
  guest.on('leave-html-full-screen', clear)
  guest.ipc.on('arc:player-left', (event) => {
    if (!guest.isDestroyed() && event.senderFrame === guest.mainFrame) clear()
  })
  whenMainCommit(guest, clear)
  whenDestroyed(guest, clear)
}

export function exitPlayer(ctx: WindowContext, guest: WebContents) {
  if (guest.isDestroyed() || ctx.window.isDestroyed()) return
  guest.send('leave-player')
}
