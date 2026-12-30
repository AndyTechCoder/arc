import { shortcutCode } from '../shared/shortcutCode'
import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import {
  boostPosition,
  boostFrame,
  editorMenu,
  validBrush,
  type BoostLayout,
  type BoostPanelRequest,
  type BoostPosition,
  type PanelInput,
  type EditorModel,
  type EditorStart,
} from '../shared/boostPanel'
import type { WindowContext } from './windows'
import { send } from './windows'
import { utilityMenu } from './menus'
import { appKit } from './appKit'
import { systemMasks } from './systemSymbols'

const mac = process.platform === 'darwin'
export const floatingBoost =
  process.env.ARC_BOOST_PANEL === '1' || (mac && process.env.ARC_BOOST_PANEL !== '0')
type Panel = { token: string; update(model: EditorModel, sequence: number): void; dispose(): void }
const open = new WeakMap<WindowContext, Panel>()

export function boostPanel(ctx: WindowContext, request: BoostPanelRequest) {
  const prior = open.get(ctx)
  if (request.kind !== 'open') {
    if (!prior || request.token !== prior.token) return false
    if (request.kind === 'dispose') prior.dispose()
    else prior.update(request.model, request.sequence)
    return true
  }
  const owner = ctx.window
  if (!floatingBoost || ctx.options.mode !== 'browser' || owner.isDestroyed() || !owner.isVisible())
    return false
  const { token, model: initial } = request
  if (!token || !initial.boost.id) return false
  let host = owner.getContentBounds()
  let layout: BoostLayout = 'palette'
  const display = (p: BoostPosition) =>
    screen.getDisplayNearestPoint({ x: Math.round(p.right - 92), y: Math.round(p.top + 294) }).workArea
  const guard = (owner: Electron.Rectangle) =>
    request.peekTools ? { owner, tools: request.peekTools } : undefined
  const start = boostFrame(
    screen.getDisplayMatching(host).workArea,
    boostPosition(host),
    layout,
    guard(host),
  )
  if (!start) return false
  prior?.dispose()
  let position = start.at
  let dragged = false
  let drag: BoostPosition | undefined
  const panelWindow = new BrowserWindow({
    ...start.frame,
    parent: owner,
    title: 'Boost Editor',
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: true,
    acceptFirstMouse: true,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, 'boost-panel.cjs'),
      partition: 'arc-boost-panel',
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
  if (!mac) panelWindow.setMenu(null)
  const web = panelWindow.webContents
  web.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  web.session.setPermissionCheckHandler(() => false)
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (e) => e.preventDefault())
  return new Promise<boolean>((resolve) => {
    let ready = false
    let model = initial
    let sequence = 0
    let timeout: NodeJS.Timeout
    let resize: NodeJS.Timeout | undefined
    const active = () => open.get(ctx) === panel && !web.isDestroyed() && !panelWindow.isDestroyed()
    const close = () => {
      if (open.get(ctx) !== panel) return
      open.delete(ctx)
      clearTimeout(timeout)
      clearTimeout(resize)
      owner.off('move', follow)
      owner.off('resize', follow)
      owner.off('closed', dispose)
      owner.off('hide', done)
      owner.off('minimize', done)
      screen.off('display-metrics-changed', follow)
      screen.off('display-removed', follow)
      if (!ready) resolve(false)
    }
    function dispose() {
      close()
      if (!panelWindow.isDestroyed()) panelWindow.destroy()
    }
    function done() {
      if (ready && open.get(ctx) === panel && !owner.isDestroyed())
        send(ctx, 'boostPanel', { token, sequence, action: { kind: 'command', command: 'done' } })
      dispose()
    }
    function update(value: EditorModel, ack: number) {
      if (
        !active() ||
        value.boost.id !== initial.boost.id ||
        value.boost.profileId !== initial.boost.profileId ||
        value.boost.host !== initial.boost.host
      )
        return
      model = value
      if (ready) web.send('boost-panel:model', value, ack)
    }
    function place(p: BoostPosition, work = display(p), bounds = host) {
      if (!active()) return
      const next = boostFrame(work, p, layout, dragged ? undefined : guard(bounds))
      if (!next) return
      position = next.at
      panelWindow.setBounds(next.frame, false)
      web.send('boost-panel:inset', next.inset)
    }
    function follow() {
      if (!active() || owner.isDestroyed()) return
      const bounds = owner.getContentBounds()
      if (!dragged) place(boostPosition(bounds), screen.getDisplayMatching(bounds).workArea, bounds)
      else place({ right: position.right + bounds.x - host.x, top: position.top + bounds.y - host.y })
      host = bounds
    }
    let material = false
    function glass(scale: number, opacity: number) {
      if (
        !mac ||
        !appKit ||
        layout !== 'advanced' ||
        !Number.isFinite(scale) ||
        !Number.isFinite(opacity)
      )
        return
      const applied =
        appKit.boostMaterial(panelWindow.getNativeWindowHandle(), scale, opacity, model.dark) &&
        scale > 0
      if (applied !== material) {
        material = applied
        web.send('boost-panel:glass', material)
      }
    }
    function arrange(next: BoostLayout) {
      clearTimeout(resize)
      const shrink = layout === 'code' && next !== 'code' && model.animations
      const apply = () => {
        // Remove the mask while the handle still has the expanded bounds.
        if (layout === 'advanced') glass(0, 0)
        layout = next
        place(position)
      }
      // Let the surface finish its 130 ms contraction before cropping
      // the native container. Expansion needs the extra space up front.
      if (shrink) resize = setTimeout(apply, 150)
      else if (next !== layout) apply()
    }
    const panel = { token, update, dispose }
    open.set(ctx, panel)
    timeout = setTimeout(dispose, 5000)
    owner.on('move', follow)
    owner.on('resize', follow)
    owner.on('closed', dispose)
    owner.on('hide', done)
    owner.on('minimize', done)
    screen.on('display-metrics-changed', follow)
    screen.on('display-removed', follow)
    panelWindow.once('closed', done)
    web.once('render-process-gone', done)
    web.ipc.handle('boost-panel:menu', (event, saved: boolean, edited: boolean) => {
      if (!active() || !ready || event.senderFrame !== web.mainFrame) return null
      return utilityMenu(panelWindow, editorMenu(!!saved, !!edited))
    })
    web.ipc.on('boost-panel:input', (event, input: PanelInput) => {
      if (!active() || event.senderFrame !== web.mainFrame || !input) return
      if (input.kind === 'ready') {
        if (ready) return
        if (owner.isDestroyed() || !owner.isVisible() || owner.isMinimized()) return dispose()
        ready = true
        clearTimeout(timeout)
        web.send('boost-panel:model', model, 0)
        panelWindow.show()
        panelWindow.focus()
        resolve(true)
        return
      }
      if (!ready) return
      switch (input.kind) {
        case 'glass':
          if (input.scale >= 0.9 && input.scale <= 1.05 && input.opacity >= 0 && input.opacity <= 1)
            glass(input.scale, input.opacity)
          break
        case 'paint':
          if (mac) panelWindow.invalidateShadow()
          break
        case 'layout':
          if (['advanced', 'code', 'palette'].includes(input.layout)) arrange(input.layout)
          break
        case 'drag':
          drag = position
          break
        case 'move':
          if (
            drag &&
            Number.isFinite(input.x) &&
            Number.isFinite(input.y) &&
            Math.abs(input.x) < 100000 &&
            Math.abs(input.y) < 100000
          ) {
            dragged = true
            place({ right: drag.right + input.x, top: drag.top + input.y })
          }
          break
        case 'end':
          drag = undefined
          break
        case 'action': {
          const { action } = input
          if (!action || !Number.isSafeInteger(input.sequence) || input.sequence <= sequence) return
          if (action.kind === 'edit' && !validBrush(action.patch)) return
          if (
            (action.kind === 'script' || action.kind === 'style') &&
            (!action.origin ||
              action.origin !== (action.kind === 'script' ? model.origin : model.styleOrigin) ||
              typeof action.text !== 'string' ||
              action.text.length > 2_000_000)
          )
            return
          sequence = input.sequence
          send(ctx, 'boostPanel', { token, sequence, action })
          break
        }
      }
    })
    web.on('before-input-event', (event, key) => {
      if (key.type === 'keyDown' && shortcutCode(key) === 'KeyW' && (mac ? key.meta : key.control)) {
        event.preventDefault()
        done()
      }
    })
    void panelWindow
      .loadFile(join(__dirname, 'boost-panel.html'))
      .then(() => {
        if (!active()) return
        const masks = Object.fromEntries(
          Object.entries(systemMasks() ?? {}).filter(([name]) => name.startsWith('boost')),
        )
        const start: EditorStart = { model, masks, mac }
        web.send('boost-panel:start', start)
      })
      .catch(dispose)
  })
}
