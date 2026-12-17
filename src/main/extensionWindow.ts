import { hostOfGuest } from './windows'
import { join } from 'node:path'
import { BrowserWindow, screen, webContents, type Session } from 'electron'
import type { ExtensionInfo, Requests } from '../shared/bridge'
import { extensionPosition } from '../shared/extensionActions'
import { webURL } from '../shared/urls'
import { send, type WindowContext } from './windows'

const openPopups = new WeakMap<Electron.BaseWindow, BrowserWindow>()
const openOptions = new WeakMap<Session, Map<string, BrowserWindow>>()

export async function extensionWindow(
  ctx: WindowContext,
  ses: Session,
  item: ExtensionInfo,
  request: Requests['extensions'][0],
) {
  const { op, tabId, anchor } = request
  const popup = op === 'open'
  const path = popup ? (request.popup ?? item.popup) : item.options
  if (!path) return
  if (tabId !== undefined) {
    const guest = webContents.fromId(tabId)
    if (
      !guest ||
      guest.isDestroyed() ||
      guest.session !== ses ||
      hostOfGuest(guest) !== ctx.window.webContents
    )
      throw Error('The extension’s tab is no longer available.')
  }
  const url = new URL(path, 'chrome-extension://' + item.id + '/')
  const own = (value: URL | null) =>
    value?.protocol === 'chrome-extension:' &&
    value.hostname === item.id &&
    !value.port &&
    !value.username &&
    !value.password
  if (!own(url)) throw Error('Unsupported extension URL')
  const parent = ctx.window
  if (parent.isDestroyed()) return
  let options = openOptions.get(ses)
  if (!options) {
    options = new Map()
    openOptions.set(ses, options)
  }
  if (!popup) {
    const previous = options.get(item.id)
    if (previous && !previous.isDestroyed()) {
      previous.show()
      previous.focus()
      return
    }
  } else openPopups.get(parent)?.destroy()
  const key = 'extension-window-position'
  let moved = popup ? ctx.library.get<{ x: number; y: number } | undefined>(key, undefined) : undefined
  if (moved && (!Number.isFinite(moved.x) || !Number.isFinite(moved.y))) moved = undefined
  const win = new BrowserWindow({
    show: false,
    title: item.name,
    width: popup ? 472 : 760,
    height: popup ? 380 : 620,
    resizable: !popup,
    maximizable: !popup,
    minimizable: !popup,
    fullscreenable: !popup,
    parent,
    autoHideMenuBar: true,
    webPreferences: {
      session: ses,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: popup ? join(__dirname, 'extension-popup.cjs') : undefined,
      enablePreferredSizeMode: popup,
      webSecurity: true,
    },
  })
  const wc = win.webContents
  if (popup) openPopups.set(parent, win)
  else options.set(item.id, win)
  const close = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  const unloaded = (_: Electron.Event, ext: Electron.Extension) => {
    if (ext.id === item.id) close()
  }
  ses.extensions.on('extension-unloaded', unloaded)
  win.once('closed', () => {
    ses.extensions.off('extension-unloaded', unloaded)
    if (popup && openPopups.get(parent) === win) openPopups.delete(parent)
    if (!popup && options.get(item.id) === win) options.delete(item.id)
  })
  function open(href: string) {
    const url = webURL(href)
    if (url && !parent.isDestroyed()) {
      const space = ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)
      if (space?.profileId === request.profileId)
        send(ctx, 'link', { where: 'foreground', url: url.href })
    }
  }
  wc.setWindowOpenHandler(({ url }) => {
    open(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (event, href) => {
    if (!own(URL.parse(href))) {
      event.preventDefault()
      open(href)
    }
  })
  wc.on('will-redirect', (event, href, _inPlace, main) => {
    if (main && !own(URL.parse(href))) event.preventDefault()
  })
  wc.on('before-input-event', (e, key) => {
    if (key.type !== 'keyDown') return
    if (
      (popup && key.key === 'Escape') ||
      ((process.platform === 'darwin' ? key.meta : key.control) && key.code === 'KeyW')
    ) {
      e.preventDefault()
      win.close()
    }
  })
  let notifySize!: () => void
  const sized = new Promise<void>((resolve) => {
    notifySize = resolve
  })
  if (popup) {
    let sizing = false
    let dragging = false
    const layout = (size?: Electron.Size) => {
      if (parent.isDestroyed() || win.isDestroyed()) return
      const bounds = parent.getBounds()
      const work = screen.getDisplayMatching(moved ? { ...moved, width: 1, height: 1 } : bounds).workArea
      const frame = win.getBounds()
      const content = win.getContentBounds()
      const width = size
        ? Math.min(Math.max(25, Math.round(size.width)), 800) + frame.width - content.width
        : frame.width
      const height = size
        ? Math.min(Math.max(25, Math.round(size.height)), 600) + frame.height - content.height
        : frame.height
      const fit = { width: Math.min(work.width, width), height: Math.min(work.height, height) }
      const point = extensionPosition(bounds, work, fit, anchor, moved)
      if (
        point.x === frame.x &&
        point.y === frame.y &&
        fit.width === frame.width &&
        fit.height === frame.height
      )
        return
      sizing = true
      try {
        win.setBounds({ ...point, ...fit })
      } finally {
        sizing = false
      }
    }
    layout()
    let observed = false
    wc.ipc.on('arc:extension-size', (e, size) => {
      if (e.senderFrame !== wc.mainFrame || !own(URL.parse(e.senderFrame.url))) return
      if (!Number.isFinite(size?.width) || !Number.isFinite(size?.height)) return
      observed = true
      layout(size)
      notifySize()
    })
    wc.on('preferred-size-changed', (_e, size) => {
      if (!observed && size.width > 0 && size.height > 0) layout(size)
    })
    win.on('will-move', () => {
      if (!sizing) dragging = true
    })
    win.on('move', () => {
      if (!dragging || sizing || win.isDestroyed()) return
      const { x, y } = win.getBounds()
      moved = { x, y }
    })
    win.on('moved', () => {
      if (!dragging) return
      dragging = false
      if (moved) ctx.library.put(key, moved)
    })
    win.on('blur', () => {
      if (!wc.isDestroyed() && !wc.isDevToolsOpened()) close()
    })
  }
  try {
    await win.loadURL(url.href)
    if (popup) await Promise.race([sized, new Promise((resolve) => setTimeout(resolve, 120))])
    if (!win.isDestroyed()) win.show()
  } catch (e) {
    if (!win.isDestroyed()) {
      close()
      throw e
    }
  }
}
