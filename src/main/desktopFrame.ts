import {
  BaseWindow,
  BrowserWindow,
  WebContentsView,
  type BrowserWindowConstructorOptions,
} from 'electron'

export type DesktopFrame = BaseWindow & Pick<BrowserWindow, 'webContents' | 'capturePage'>

// The document and the transparent browser controls are sibling Chromium
// views. This lets a window place a translucent command palette in front
// of a running website without starting another renderer or recording it.
const foregrounds = new WeakMap<BaseWindow, WebContentsView>()
const closed = new WeakSet<Electron.WebContents>()
export const closingControls = (sender: Electron.WebContents) => closed.has(sender)
export const foreground = (win: BaseWindow) => foregrounds.get(win)
export function desktopFrame(options: BrowserWindowConstructorOptions, move: boolean): DesktopFrame {
  if (!move) return new BrowserWindow(options)
  const { webPreferences, ...windowOptions } = options
  const base = new BaseWindow(windowOptions)
  const controls = new WebContentsView({ webPreferences })
  controls.setBackgroundColor('#00000000')
  controls.setBackgroundBlur(0)
  const wc = controls.webContents
  const host = Object.assign(base, {
    webContents: wc,
    capturePage: wc.capturePage.bind(wc),
  })
  foregrounds.set(base, controls)
  base.contentView.addChildView(controls)
  const layout = () => {
    if (base.isDestroyed() || wc.isDestroyed()) return
    const [width, height] = base.getContentSize()
    controls.setBounds({ x: 0, y: 0, width, height })
  }
  layout()
  base.on('resize', layout)
  base.contentView.on('bounds-changed', layout)
  base.on('focus', () => {
    // AppKit can deliver one last focus notification while the native
    // window is gone and its independently owned renderer is still live.
    if (base.isDestroyed() || wc.isDestroyed()) return
    if (!base.contentView.children.some((v) => v !== controls && v.getVisible())) wc.focus()
  })
  base.once('closed', () => {
    foregrounds.delete(base)
    // Unloading the controls and detaching WebContentsViews can enqueue
    // final layout IPC after the native window has already gone away.
    closed.add(wc)
    if (!wc.isDestroyed()) wc.close()
  })
  return host
}
// The shell sends a separate first-frame acknowledgement after layout.
export function onFrameLoad(window: DesktopFrame, ready: () => void) {
  if (window instanceof BrowserWindow) window.once('ready-to-show', ready)
  else
    window.webContents.once('did-finish-load', () => {
      if (!window.isDestroyed()) ready()
    })
}
function isDesktopFrame(window: BaseWindow): window is DesktopFrame {
  return window instanceof BrowserWindow || foregrounds.has(window)
}
export function focusedHost() {
  const win = BaseWindow.getFocusedWindow()
  if (win && isDesktopFrame(win)) return win
  return null
}
