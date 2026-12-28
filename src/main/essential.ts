import { shortcutCode } from '../shared/shortcutCode'
import { BrowserWindow, screen } from 'electron'
import { join } from 'node:path'
import { keyFor, shortcutParts } from '../shared/commands'
import type { WindowContext } from './windows'

const mac = process.platform === 'darwin'
let panel: BrowserWindow | undefined
const names = ['newTab', 'switcher', 'copy', 'split', 'little']

export function refreshEssential(shortcuts: Record<string, string>) {
  if (!panel || panel.isDestroyed()) return
  const keys = names.map((id) => shortcutParts(keyFor(id, shortcuts, mac), mac))
  panel.webContents.send('guide:keys', keys)
}

// Keep the guide out of the window session, page focus tracking and tab
// ownership. Its dedicated preload receives only five shortcut labels.
export function showEssential(ctx: WindowContext, viewAll: () => void) {
  if (panel && !panel.isDestroyed()) {
    if (panel.isMinimized()) panel.restore()
    panel.show()
    panel.focus()
    return
  }
  const area = screen.getDisplayMatching(ctx.window.getBounds()).workArea
  const width = Math.min(area.width, 475)
  const height = Math.min(area.height, 462)
  const win = new BrowserWindow({
    title: 'Essential Keyboard Shortcuts',
    x: area.x + Math.max(0, area.width - width - 10),
    y: area.y + Math.min(10, area.height - height),
    width,
    height,
    useContentSize: true,
    show: false,
    frame: mac,
    titleBarStyle: mac ? 'hidden' : undefined,
    trafficLightPosition: mac ? { x: 13, y: 12 } : undefined,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    resizable: false,
    alwaysOnTop: true,
    autoHideMenuBar: true,
    hasShadow: true,
    roundedCorners: true,
    backgroundColor: '#161c2f',
    webPreferences: {
      preload: join(__dirname, 'essential.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
      devTools: false,
      disableDialogs: true,
    },
  })
  panel = win
  if (!mac) win.setMenuBarVisibility(false)
  const web = win.webContents
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (e) => e.preventDefault())
  web.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown' || key.isComposing) return
    if (key.code === 'Escape' || (shortcutCode(key) === 'KeyW' && (mac ? key.meta : key.control))) {
      event.preventDefault()
      win.close()
    }
  })
  web.ipc.on('guide:action', (e, action) => {
    if (win.isDestroyed() || e.senderFrame !== web.mainFrame) return
    if (action === 'ready') {
      refreshEssential(ctx.shared.data.settings.shortcuts)
      return
    }
    if (action === 'painted') {
      if (!win.isVisible()) win.show()
      return
    }
    if (action === 'all' || action === 'close') {
      if (action === 'all') viewAll()
      win.close()
    }
  })
  win.once('closed', () => {
    if (panel === win) panel = undefined
  })
  void win.loadFile(join(__dirname, 'essential.html')).catch(() => {
    if (!win.isDestroyed()) win.destroy()
  })
}
