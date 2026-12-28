import { shortcutCode } from '../shared/shortcutCode'
import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { readLocalTheme } from '../shared/arcFormat'
import { paints } from '../shared/colors'
import {
  themePanelFrame,
  type ThemePanelInput,
  type ThemePanelModel,
  type ThemePanelRequest,
} from '../shared/themePanel'
import { themeTick, appKit } from './appKit'
import { appearance } from './appearance'
import { send, type WindowContext } from './windows'

type Panel = { token: string; dismiss(): void; dispose(): void }
const panels = new WeakMap<WindowContext, Panel>()

// A Space card can end right at the edge of the browser. The palette
// is a child window, not a crop of the page or a second browser. Only
// values for this one edit travel across its isolated bridge.
export function themePanel(ctx: WindowContext, request: ThemePanelRequest) {
  const prior = panels.get(ctx)
  if (request.kind !== 'open') {
    if (prior?.token !== request.token) return false
    if (request.kind === 'dispose') prior.dispose()
    else prior.dismiss()
    return true
  }
  const owner = ctx.window
  if (ctx.options.mode !== 'browser' || owner.isDestroyed() || !owner.isVisible()) return false
  const { token, right, y, width, space } = request
  const target = ctx.store.data.spaces.find((s) => s.id === space)
  if (!target || !token || ![right, y, width].every(Number.isFinite)) return false
  const host = owner.getContentBounds()
  if (right < 0 || right > host.width + width || y < 0 || y > host.height || width > host.width)
    return false
  const point = { x: Math.round(host.x + right), y: Math.round(host.y + y) }
  const display = screen.getDisplayNearestPoint({ x: Math.round(point.x - width / 2), y: point.y })
  const placement = themePanelFrame(display.workArea, host.x + right, width, host.y + y)
  if (!placement) return false
  prior?.dispose()
  const mac = process.platform === 'darwin'
  const win = new BrowserWindow({
    ...placement.frame,
    parent: owner,
    show: false,
    frame: false,
    title: 'Edit Theme',
    transparent: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    movable: false,
    hasShadow: false,
    acceptFirstMouse: true,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, 'theme-panel.cjs'),
      partition: 'arc-theme-panel',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      disableDialogs: true,
      spellcheck: false,
      devTools: false,
    },
  })
  if (!mac) win.setMenu(null)
  const web = win.webContents
  web.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  web.session.setPermissionCheckHandler(() => false)
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (e) => e.preventDefault())
  const { settings } = ctx.store.data
  const model: ThemePanelModel = {
    value: target.theme,
    appearance: settings.appearance,
    systemDark: appearance().systemDark,
    animations: settings.animations,
    page: settings.themePresetPage,
    y: placement.pivot,
    flip: placement.flip,
    mac,
  }
  return new Promise<boolean>((resolve) => {
    let material = false
    let ready = false
    let leaving = false
    let timeout: NodeJS.Timeout
    function cleanup() {
      if (panels.get(ctx) !== panel) return
      clearTimeout(timeout)
      panels.delete(ctx)
      owner.off('move', dismiss)
      owner.off('resize', dismiss)
      owner.off('hide', dismiss)
      owner.off('minimize', dismiss)
      owner.off('closed', dispose)
      if (ready) send(ctx, 'themePanel', { token, kind: 'done' })
      else resolve(false)
    }
    function dispose() {
      cleanup()
      if (!win.isDestroyed()) win.destroy()
    }
    function dismiss() {
      if (leaving || panels.get(ctx) !== panel) return
      if (!ready) {
        // A second click while loading is a dismissal. A failed launch
        // alone should switch to the in-window fallback.
        resolve(true)
        send(ctx, 'themePanel', { token, kind: 'done' })
        return dispose()
      }
      if (web.isDestroyed()) return dispose()
      leaving = true
      web.send('theme-panel:close')
      // Also release the parent if the editor stopped responding.
      timeout = setTimeout(dispose, 500)
    }
    const panel = { token, dismiss, dispose }
    panels.set(ctx, panel)
    timeout = setTimeout(dispose, 5000)
    owner.on('move', dismiss)
    owner.on('resize', dismiss)
    owner.on('hide', dismiss)
    owner.on('minimize', dismiss)
    owner.on('closed', dispose)
    win.once('closed', cleanup)
    win.on('blur', dismiss)
    web.once('render-process-gone', dispose)
    web.ipc.on('theme-panel:input', (event, input: ThemePanelInput) => {
      if (
        panels.get(ctx) !== panel ||
        web.isDestroyed() ||
        event.senderFrame !== web.mainFrame ||
        !input
      )
        return
      if (input.kind === 'ready') {
        if (ready) return
        if (owner.isDestroyed() || !owner.isVisible() || owner.isMinimized()) return dispose()
        ready = true
        clearTimeout(timeout)
        win.show()
        win.focus()
        resolve(true)
        return
      }
      if (!ready) return
      if (input.kind === 'done') return dispose()
      if (input.kind === 'glass') {
        if (!mac || !appKit || !Number.isFinite(input.scale) || typeof input.dark !== 'boolean') return
        const applied = appKit.themeMaterial(
          win.getNativeWindowHandle(),
          input.scale,
          model.y,
          model.flip,
          input.dark,
        )
        if (applied && !material) {
          material = true
          web.send('theme-panel:glass')
        }
        return
      }
      if (leaving) return
      if (input.kind === 'tick') {
        if (win.isFocused()) themeTick(ctx)
      } else if (input.kind === 'theme') {
        const value = readLocalTheme(input.value)
        if (value) send(ctx, 'themePanel', { token, kind: 'theme', value })
      } else if (input.kind === 'appearance' && ['auto', 'light', 'dark'].includes(input.value)) {
        send(ctx, 'themePanel', { token, kind: 'appearance', value: input.value })
      } else if (
        input.kind === 'page' &&
        Number.isInteger(input.value) &&
        input.value >= 0 &&
        input.value < paints.length
      ) {
        send(ctx, 'themePanel', { token, kind: 'page', value: input.value })
      }
    })
    web.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && shortcutCode(key) === 'KeyW' && (mac ? key.meta : key.control)) {
        event.preventDefault()
        dismiss()
      }
    })
    void win
      .loadFile(join(__dirname, 'theme-panel.html'))
      .then(() => {
        if (!web.isDestroyed() && panels.get(ctx) === panel) web.send('theme-panel:model', model)
      })
      .catch(dispose)
  })
}
