import { shortcutCode } from '../shared/shortcutCode'
import { BrowserWindow, nativeTheme, screen, type BaseWindow } from 'electron'
import { join } from 'node:path'
import { buildVersion } from './updates'
import type { Events } from '../shared/bridge'

const mac = process.platform === 'darwin'
type Visit = (page: Events['aboutLink']) => void
let displayed: { win: BrowserWindow; visit: Visit; icon: number; refresh: () => void } | undefined

// Frame measurements on macOS 15: 360 x 258 including 28 pt of native
// title bar. Use the actual title bar on newer systems too.
export function showAbout(owner: BaseWindow, icon: number, visit: Visit) {
  if (displayed && !displayed.win.isDestroyed()) {
    displayed.visit = visit
    if (displayed.icon !== icon) {
      displayed.icon = icon
      displayed.refresh()
    }
    displayed.win.show()
    displayed.win.focus()
    return
  }
  const { bounds, workArea } = screen.getDisplayMatching(owner.getBounds())
  const width = 360
  const height = 230
  const created = new BrowserWindow({
    title: mac ? ' ' : 'About Arc Rebuilt',
    width,
    height,
    useContentSize: true,
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.max(workArea.y, Math.round(bounds.y + (bounds.height - height - 28) / 4 - 2)),
    show: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#323232' : '#f6f6f6',
    webPreferences: {
      preload: join(__dirname, 'about.cjs'),
      partition: 'arc-about',
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      disableDialogs: true,
      webviewTag: false,
      devTools: false,
    },
  })
  const web = created.webContents
  if (!mac) created.setMenu(null)
  const appearance = () => {
    if (!web.isDestroyed())
      web.send('about:details', {
        version: buildVersion(),
        engine: process.versions.chrome,
        icon: displayed?.icon ?? icon,
        dark: nativeTheme.shouldUseDarkColors,
      })
  }
  displayed = { win: created, visit, icon, refresh: appearance }
  if (mac) web.on('page-title-updated', (event) => event.preventDefault())
  web.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  web.session.setPermissionCheckHandler(() => false)
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (event) => event.preventDefault())
  web.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown' || key.isComposing) return
    if (key.key === 'Escape' || (shortcutCode(key) === 'KeyW' && (mac ? key.meta : key.control))) {
      event.preventDefault()
      created.close()
    }
  })
  web.ipc.on('about:close', (event) => {
    if (event.senderFrame === web.mainFrame && !created.isDestroyed()) created.close()
  })
  web.ipc.on('about:open', (event, destination: unknown) => {
    if (
      event.senderFrame !== web.mainFrame ||
      displayed?.win !== created ||
      created.isDestroyed() ||
      !created.isFocused()
    )
      return
    if (destination === 'project' || destination === 'credits' || destination === 'acknowledgements')
      displayed.visit(destination)
  })
  web.ipc.on('about:ready', (event) => {
    if (event.senderFrame === web.mainFrame) appearance()
  })
  web.ipc.on('about:painted', (event) => {
    if (event.senderFrame === web.mainFrame && !created.isDestroyed() && !created.isVisible())
      created.show()
  })
  nativeTheme.on('updated', appearance)
  created.once('closed', () => {
    nativeTheme.off('updated', appearance)
    if (displayed?.win === created) displayed = undefined
  })
  void created.loadFile(join(__dirname, 'about.html')).catch(() => {
    if (!created.isDestroyed()) created.destroy()
  })
}
