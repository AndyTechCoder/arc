import type { BaseWindow } from 'electron'

// The OS can hand back focus a run-loop turn after the sheet closes or
// after we activate the parent of an extension's options window. Wait
// only for that window. Never activate another app or retry a focus call.
export function waitForWindowFocus(win: BaseWindow, signal: AbortSignal) {
  if (signal.aborted || win.isDestroyed()) return false
  if (win.isFocused()) return true
  return new Promise<boolean>((resolve) => {
    function focused() {
      if (win.isDestroyed() || win.isFocused()) finish()
    }
    function finish() {
      clearTimeout(timer)
      win.off('focus', focused)
      win.off('closed', finish)
      signal.removeEventListener('abort', finish)
      resolve(!signal.aborted && !win.isDestroyed() && win.isFocused())
    }
    const timer = setTimeout(finish, 1000)
    win.on('focus', focused)
    win.once('closed', finish)
    signal.addEventListener('abort', finish, { once: true })
  })
}
