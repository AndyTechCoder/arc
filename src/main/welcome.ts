import { BaseWindow, screen, type BrowserWindow } from 'electron'
import { welcomeFrame } from '../shared/welcomeFrame'

export function welcomeBounds() {
  const { bounds, workArea } = screen.getPrimaryDisplay()
  return welcomeFrame(bounds, workArea.y)
}

// A non-interactive dimmer behind the welcome window. Never cover another
// focused app, take keyboard focus, or intercept a click on the desktop.
const dimmers = new WeakMap<BrowserWindow, () => void>()
export function showWelcome(window: BrowserWindow) {
  if (dimmers.has(window) || process.platform !== 'darwin') return
  const display = () => screen.getDisplayMatching(window.getBounds())
  const shade = new BaseWindow({
    ...display().bounds,
    show: false,
    frame: false,
    roundedCorners: false,
    backgroundColor: '#000000',
    opacity: 0.85,
    focusable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    enableLargerThanScreen: true,
  })
  shade.setIgnoreMouseEvents(true)
  const show = () => {
    if (shade.isDestroyed() || window.isDestroyed() || window.isFullScreen() || !window.isFocused())
      return
    shade.setBounds(display().bounds)
    if (!shade.isVisible()) {
      shade.showInactive()
      window.moveTop()
    }
  }
  const hide = () => {
    if (!shade.isDestroyed()) shade.hide()
  }
  const onClose = () => hideWelcome(window)
  window.on('focus', show)
  window.on('moved', show)
  window.on('leave-full-screen', show)
  window.on('enter-full-screen', hide)
  window.on('blur', hide)
  window.on('hide', hide)
  window.on('minimize', hide)
  window.once('closed', onClose)
  dimmers.set(window, () => {
    window.off('focus', show)
    window.off('moved', show)
    window.off('leave-full-screen', show)
    window.off('enter-full-screen', hide)
    window.off('blur', hide)
    window.off('hide', hide)
    window.off('minimize', hide)
    window.off('closed', onClose)
    if (!shade.isDestroyed()) shade.destroy()
  })
  show()
}
export function hideWelcome(window: BrowserWindow) {
  dimmers.get(window)?.()
  dimmers.delete(window)
}
