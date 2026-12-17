import type { WebContents } from 'electron'
import type { WindowContext } from './windows'

type Player = { guest: WebContents; priorFullscreen: boolean; closing: boolean }
const current = new WeakMap<WindowContext, Player>()

// A browser window can already occupy a macOS Space before a page asks for
// full screen. Keep that choice separate from a video's temporary request.
export function browserFullscreen(ctx: WindowContext) {
  return current.get(ctx)?.priorFullscreen ?? ctx.window.isFullScreen()
}

export function watchPlayer(ctx: WindowContext, guest: WebContents) {
  guest.on('enter-html-full-screen', () => {
    const priorFullscreen = current.get(ctx)?.priorFullscreen ?? !!ctx.nativeFullscreen
    current.set(ctx, { guest, priorFullscreen, closing: false })
  })
  const clear = () => {
    if (current.get(ctx)?.guest === guest) current.delete(ctx)
  }
  guest.on('leave-html-full-screen', () => {
    // Electron's event may arrive before Blink has actually exited.
    if (!current.get(ctx)?.closing) clear()
  })
  guest.ipc.on('arc:player-left', (event) => {
    if (!guest.isDestroyed() && event.senderFrame === guest.mainFrame) clear()
  })
  guest.on('did-navigate', clear)
  guest.once('destroyed', clear)
}

export function exitPlayer(ctx: WindowContext, guest: WebContents) {
  const player = current.get(ctx)
  if (!player || player.guest !== guest || player.closing) return
  player.closing = true
  const win = ctx.window
  const request = () => {
    if (guest.isDestroyed() || win.isDestroyed() || current.get(ctx) !== player) return
    guest.send('leave-player')
  }
  request()
  if (process.platform !== 'darwin') {
    setTimeout(() => {
      player.closing = false
    }, 750).unref()
    return
  }
  // AppKit enters asynchronously. A DOM exit sent during its transition
  // can leave Chromium waiting for a native resize that never arrives.
  // Finish the pending transition, then release the original page again.
  const release = () => {
    if (guest.isDestroyed() || win.isDestroyed() || current.get(ctx) !== player) return
    if (!player.priorFullscreen && win.isFullScreen()) win.setFullScreen(false)
    request()
  }
  win.once('enter-full-screen', release)
  win.once('leave-full-screen', request)
  setTimeout(release, 180).unref()
  setTimeout(() => {
    win.off('enter-full-screen', release)
    win.off('leave-full-screen', request)
    release()
    player.closing = false
  }, 1200).unref()
}
