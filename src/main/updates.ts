import { shortcutCode } from '../shared/shortcutCode'
import { app, BrowserWindow, nativeTheme } from 'electron'
import { join } from 'node:path'
import { limitedBody } from '../shared/linkMetadata'
import {
  desktopFeed,
  desktopWorkflow,
  latestBuild,
  macInstaller,
  macInstallerArch,
  installerFeed,
  selectBuild,
  type Stamp,
  type UpdatePanel,
} from '../shared/updates'

declare const ARC_BUILD: Stamp
export const installedBuild = ARC_BUILD
let active: BrowserWindow | undefined

export function desktopRuns(signal: AbortSignal) {
  return publicJSON(desktopFeed, signal)
}
async function publicJSON(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Arc-Rebuilt-Update-Check' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials: 'omit',
    redirect: 'error',
  })
  const body = await limitedBody(response, 1024 * 1024)
  if (!body) throw Error('The update service is unavailable.')
  return JSON.parse(new TextDecoder().decode(body))
}
export function buildVersion() {
  const tag = ARC_BUILD.number || ARC_BUILD.commit.slice(0, 7) || 'Source'
  return app.getVersion() + ' (' + tag + ')'
}

// This channel has no signing identity for unattended upgrades. Only
// report successful builds and open their fixed GitHub page on request.
export function checkForUpdates(icon: number, open: (url: string) => void) {
  if (active && !active.isDestroyed()) {
    if (active.isMinimized()) active.restore()
    active.show()
    active.focus()
    return
  }
  const mac = process.platform === 'darwin'
  const win = (active = new BrowserWindow({
    title: '',
    width: 270,
    height: 342,
    useContentSize: true,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    frame: mac,
    titleBarStyle: mac ? 'hidden' : undefined,
    trafficLightPosition: mac ? { x: 8, y: 8 } : undefined,
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#282828' : '#ececec',
    webPreferences: {
      preload: join(__dirname, 'updates.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
    },
  }))
  const web = win.webContents
  const controller = new AbortController()
  const view: UpdatePanel = { version: buildVersion(), state: 'checking', icon }
  let url = desktopWorkflow
  let installerURL: string | undefined
  win.once('closed', () => {
    controller.abort()
    if (active === win) active = undefined
  })
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (e) => e.preventDefault())
  web.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown' || key.isComposing) return
    if (key.key === 'Escape' || ((mac ? key.meta : key.control) && shortcutCode(key) === 'KeyW')) {
      event.preventDefault()
      win.close()
    }
  })
  web.ipc.on('arc:update-action', (event, action: unknown) => {
    if (win.isDestroyed() || event.senderFrame !== web.mainFrame || !win.isFocused()) return
    if (action === 'close') win.close()
    else if (
      (action === 'open' || action === 'build') &&
      view.state !== 'checking' &&
      view.state !== 'current'
    ) {
      win.close()
      open(action === 'open' && installerURL ? installerURL : url)
    }
  })
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show()
  })
  web.once('did-finish-load', async () => {
    web.send('arc:update', view)
    try {
      const feed = await desktopRuns(controller.signal)
      const result = latestBuild(feed, ARC_BUILD)
      view.state = result.state
      view.number = result.number
      url = result.url
      const arch = macInstallerArch(
        process.platform,
        process.arch,
        mac && app.runningUnderARM64Translation,
      )
      if (
        arch &&
        (result.state === 'available' || result.state === 'source') &&
        !controller.signal.aborted
      ) {
        try {
          const build = selectBuild(feed)
          const artifacts = await publicJSON(
            installerFeed(build),
            AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]),
          )
          const selected = macInstaller(artifacts, build, arch)
          if (selected) {
            const { chip, size, version } = selected
            view.installer = { chip, size, version }
            installerURL = selected.url
          }
        } catch {
          // The run page stays available when its artifact list isn't.
        }
      }
    } catch {
      view.state = 'failed'
    }
    if (!win.isDestroyed()) web.send('arc:update', view)
  })
  void win.loadFile(join(__dirname, 'updates.html')).catch(() => {
    if (!win.isDestroyed()) win.close()
  })
}
