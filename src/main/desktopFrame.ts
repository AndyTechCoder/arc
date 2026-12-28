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
// Some window systems deliver FocusIn on the new frame a few milliseconds
// before FocusOut on the previous one. Both isFocused() checks can succeed.
// Only the last activated desktop frame may give keyboard focus to a child.
let activeFrame: DesktopFrame | undefined
const closing = new WeakSet<Electron.WebContents>()
export const closingControls = (sender: Electron.WebContents) => closing.has(sender)

// The window can still report focused while its native focus controller
// is being torn down. A tab change in flight must stop at the accepted
// close, before the OS sends 'closed'. A cancelled prompt stays interactive.
export function beginFrameClose(win: DesktopFrame) {
  if (!foregrounds.has(win)) return
  closing.add(win.webContents)
  if (activeFrame === win) activeFrame = undefined
}
export function canFocusChild(win: BaseWindow) {
  if (win.isDestroyed()) return false
  const controls = foregrounds.get(win)
  if (controls && (activeFrame !== win || closingControls(controls.webContents))) return false
  return win.isFocused()
}
// Focusing a WebContents enters the native focus controller and can
// synchronously run JS again (e.g. an activation callback or inspector
// request). Never let a nested close destroy the controller on its stack.
let focusDepth = 0
export function focusChild(win: BaseWindow, target: Electron.WebContents) {
  focusDepth++
  try {
    if (canFocusChild(win) && !target.isDestroyed() && !target.isFocused()) target.focus()
  } finally {
    focusDepth--
  }
}
export function deferDuringFocus(close: () => void) {
  if (!focusDepth) return false
  setImmediate(close)
  return true
}
export const foreground = (win: BaseWindow) => foregrounds.get(win)
// Settings and the webview renderer use BrowserWindow. Include them in
// activation order without treating popups or utility panels as frames.
const frames = new WeakSet<BaseWindow>()
function trackFrame(frame: DesktopFrame) {
  frames.add(frame)
  const clear = () => {
    if (activeFrame === frame) activeFrame = undefined
  }
  frame.on('focus', () => {
    if (!closingControls(frame.webContents)) activeFrame = frame
  })
  frame.on('blur', clear)
  frame.once('closed', clear)
  return frame
}

export function desktopFrame(options: BrowserWindowConstructorOptions, move: boolean): DesktopFrame {
  if (!move) return trackFrame(new BrowserWindow(options))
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
  trackFrame(host)
  foregrounds.set(base, controls)
  base.contentView.addChildView(controls)
  const layout = () => {
    if (closingControls(wc) || base.isDestroyed() || wc.isDestroyed()) return
    const [width, height] = base.getContentSize()
    controls.setBounds({ x: 0, y: 0, width, height })
  }
  layout()
  base.on('resize', layout)
  base.contentView.on('bounds-changed', layout)
  // Switching between two windows can queue several activation notices
  // while the native views are being reparented. A synchronous focus()
  // in an outgoing notice can raise that window again, even over a more
  // recent user selection. Wait for the native focus change to finish.
  let refocus: NodeJS.Immediate | undefined
  const cancelRefocus = () => {
    if (refocus) clearImmediate(refocus)
    refocus = undefined
  }
  base.on('blur', cancelRefocus)
  base.on('focus', () => {
    if (closingControls(wc)) return
    cancelRefocus()
    refocus = setImmediate(() => {
      refocus = undefined
      if (!canFocusChild(base) || wc.isDestroyed() || wc.isFocused()) return
      if (!base.contentView.children.some((v) => v !== controls && v.getVisible())) focusChild(base, wc)
    })
  })
  base.once('closed', () => {
    cancelRefocus()
    foregrounds.delete(base)
    // Unloading the controls and detaching WebContentsViews can enqueue
    // final layout IPC after the native window has already gone away.
    closing.add(wc)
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
  // During a handoff getFocusedWindow can return the outgoing frame
  // until its blur arrives. Both frames report isFocused() in that
  // interval. Use the same winner for menu commands and child focus.
  if (win && frames.has(win) && activeFrame && activeFrame !== win && canFocusChild(activeFrame))
    return activeFrame
  if (win && isDesktopFrame(win)) return win
  return null
}
