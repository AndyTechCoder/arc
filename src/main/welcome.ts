import { BaseWindow, screen, systemPreferences, type BrowserWindow } from 'electron'
import { welcomeFrame, shadeAlpha, shadeDuration } from '../shared/welcomeFrame'

export function welcomeBounds() {
  const { bounds, workArea } = screen.getPrimaryDisplay()
  return welcomeFrame(bounds, workArea.y)
}

// A non-interactive dimmer behind the welcome window. Never cover another
// focused app, take keyboard focus, or intercept a click on the desktop.
const dimmers = new WeakMap<BrowserWindow, () => void>()
export function showWelcome(window: BrowserWindow) {
  if (
    dimmers.has(window) ||
    process.platform !== 'darwin' ||
    systemPreferences.getAnimationSettings().prefersReducedMotion
  )
    return
  const display = () => screen.getDisplayMatching(window.getBounds())
  const shade = new BaseWindow({
    ...display().bounds,
    show: false,
    frame: false,
    roundedCorners: false,
    backgroundColor: '#000000',
    opacity: 0,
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
  const start = performance.now()
  let alpha = 0
  let timer: NodeJS.Timeout | undefined
  function tick() {
    if (window.isDestroyed() || shade.isDestroyed()) return hideWelcome(window)
    const time = performance.now() - start
    if (time >= shadeDuration) return hideWelcome(window)
    const next = Math.round(255 * shadeAlpha(time))
    if (next !== alpha) {
      shade.setOpacity(next / 255)
      alpha = next
    }
    // No timer during the steady part of the animation.
    timer = setTimeout(tick, time >= 1480 && time < 4260 ? 4260 - time : 16)
    timer.unref()
  }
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
    clearTimeout(timer)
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
  tick()
  show()
}
export function hideWelcome(window: BrowserWindow) {
  dimmers.get(window)?.()
  dimmers.delete(window)
}
