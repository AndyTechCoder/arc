import { send, whenMainCommit, whenDestroyed, whenMoved } from './windows'
import type { Rectangle, WebContents } from 'electron'
import type { WindowContext } from './windows'
import { browserFullScreen, presentationFrame } from './fullscreen'

type Player = {
  guest: WebContents
  priorFullscreen: boolean
  background: string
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

// Electron can resize the host and report native full screen before the
// guest emits enter-html-full-screen. Read the original state when the
// existing permission check succeeds, while the browser is still at rest.
const requested = new WeakMap<WebContents, ReturnType<typeof browserGeometry>>()
export function notePlayerRequest(ctx: WindowContext, guest: WebContents) {
  if (!mac && !ctx.window.isDestroyed()) requested.set(guest, browserGeometry(ctx))
}

export function playingFullScreen(ctx: WindowContext) {
  return current.has(ctx)
}

export function watchPlayer(ctx: WindowContext, guest: WebContents) {
  let win = ctx.window
  guest.on('enter-html-full-screen', () => {
    if (win.isDestroyed()) return
    const previous = current.get(ctx)
    const request = requested.get(guest)
    requested.delete(guest)
    const priorFullscreen = previous?.priorFullscreen ?? request?.fullscreen ?? !!ctx.nativeFullscreen
    // The host can grow before the web surfaces do. Fill those new
    // pixels like a letterbox until Chromium submits the larger frame.
    // Electron omits alpha from getBackgroundColor(). Mac browser and
    // Little Arc windows both start transparent for under-window vibrancy.
    const background = previous?.background ?? (mac ? '#00000000' : win.getBackgroundColor())
    const player: Player = { guest, priorFullscreen, prior: previous?.prior ?? request, background }
    current.set(ctx, player)
    // Only the main process still knows whether the window was already
    // full screen before Chromium presented the document.
    send(ctx, 'playerEntered', { guestId: guest.id, priorFullscreen })
    win.setBackgroundColor('#000000')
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
    requested.delete(guest)
    const player = current.get(ctx)
    if (player?.guest !== guest) return
    current.delete(ctx)
    if (win.isDestroyed()) return
    if (mac && player.prior && win.isSimpleFullScreen()) win.setSimpleFullScreen(false)
    // Destroying a full-screen guest can skip Chromium's exit notification.
    // Return the enclosing window only if the page took it full screen.
    if (!mac && !player.priorFullscreen && win.isFullScreen()) win.setFullScreen(false)
    if (!win.isDestroyed() && !current.has(ctx)) win.setBackgroundColor(player.background)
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
