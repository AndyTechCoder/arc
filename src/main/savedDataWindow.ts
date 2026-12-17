import { BrowserWindow, nativeTheme, powerMonitor, session } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import type { Requests } from '../shared/bridge'
import type { ManagerRequest, ManagerView, ManagerInfo } from '../shared/savedData'
import type { WindowContext } from './windows'
import { Vault } from './vault'

export interface FillTarget {
  destination: import('../shared/formFields').FillDestination
  live: () => boolean
  send: (value: string) => Promise<boolean>
}
const open = new Map<string, BrowserWindow>()
export function closeManager(profileId: string) {
  const win = open.get(profileId)
  if (win && !win.isDestroyed()) win.destroy()
}

// No site code, sidebar preload, browser history, disk cache or extensions
// share this window. Its IPC handlers are attached to its own main frame.
export function openManager(
  ctx: WindowContext,
  { profileId, section }: Requests['openManager'][0],
  fill?: FillTarget,
) {
  const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
  if (
    ctx.options.mode !== (fill ? 'browser' : 'settings') ||
    ctx.store !== ctx.shared ||
    !ctx.window.isFocused() ||
    !profile ||
    (section !== 'passwords' && section !== 'cards')
  )
    return
  const existing = open.get(profileId)
  if (existing && !existing.isDestroyed()) {
    if (existing.isMinimized()) existing.restore()
    existing.show()
    existing.focus()
    return
  }

  const key = 'protected-data-' + profileId
  const vault = new Vault(
    profileId,
    {
      read: () => ctx.library.get<unknown>(key, undefined),
      save: (value) => ctx.library.put(key, value),
    },
    fill?.destination,
  )
  const dark = nativeTheme.shouldUseDarkColors
  const info: ManagerInfo = { section, profile: profile.name, dark, destination: fill?.destination }
  const partition = 'local-data-' + randomUUID()
  const isolated = session.fromPartition(partition, { cache: false })
  const location = join(__dirname, 'manager.html')
  const url = pathToFileURL(location).href
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_sender, _permission, callback) => callback(false))
  isolated.webRequest.onBeforeRequest((request, done) =>
    done({ cancel: !request.url.startsWith('file:') }),
  )

  const win = new BrowserWindow({
    title: fill
      ? 'Fill from ' + profile.name
      : (section === 'cards' ? 'Payment methods' : 'Password Manager') + ' — ' + profile.name,
    width: fill ? 448 : 980,
    height: fill ? 392 : 656,
    minWidth: fill ? 390 : 490,
    minHeight: fill ? 305 : 460,
    useContentSize: true,
    parent: ctx.window,
    modal: true,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: dark ? '#1f1f1f' : '#ffffff',
    webPreferences: {
      preload: join(__dirname, 'saved-data.cjs'),
      session: isolated,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      webSecurity: true,
      devTools: false,
      spellcheck: false,
      disableDialogs: true,
    },
  })
  if (process.platform === 'darwin' || process.platform === 'win32') win.setContentProtection(true)
  open.set(profileId, win)
  const web = win.webContents
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (e) => e.preventDefault())
  web.on('will-attach-webview', (e) => e.preventDefault())
  web.on('before-input-event', (e, key) => {
    if (key.type !== 'keyDown' || key.isComposing) return
    const mod = process.platform === 'darwin' ? key.meta : key.control
    if (mod && key.code === 'KeyW') {
      e.preventDefault()
      win.close()
    }
    if (mod && (key.code === 'KeyR' || key.code === 'KeyP' || key.code === 'KeyS')) e.preventDefault()
  })

  let deadline: NodeJS.Timeout | undefined
  const lock = () => {
    clearTimeout(deadline)
    vault.lock()
    if (!web.isDestroyed()) web.send('entries:locked')
  }
  const reset = () => {
    clearTimeout(deadline)
    deadline = setTimeout(lock, 3 * 60_000)
    deadline.unref()
  }
  web.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && win.isFocused()) reset()
  })
  win.on('blur', lock)
  win.on('hide', lock)
  win.on('minimize', lock)
  powerMonitor.on('lock-screen', lock)
  powerMonitor.on('suspend', lock)
  const valid = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) =>
    !win.isDestroyed() &&
    !web.isDestroyed() &&
    event.sender === web &&
    event.senderFrame === web.mainFrame &&
    web.getURL() === url &&
    !!ctx.shared.data.profiles.find((p) => p.id === profileId)

  web.ipc.handle('entries:start', (event) => {
    if (!valid(event)) throw Error('Close this window and try again.')
    return info
  })
  web.ipc.handle('entries:request', async (event, command: ManagerRequest): Promise<ManagerView> => {
    const locked: ManagerView = { status: 'locked', items: [] }
    if (!valid(event)) return locked
    if (!win.isFocused() && command?.op !== 'state' && command?.op !== 'lock') return locked
    if (!win.isFocused()) vault.lock()
    reset()
    if (command?.op === 'fill') {
      if (!fill || !fill.live())
        return { ...locked, error: 'The field changed. Close this window and try again.' }
      let success = false
      try {
        const value = vault.selectedValue(command.id)
        if (value) success = await fill.send(value)
      } catch {}
      vault.lock()
      if (success) {
        setImmediate(() => {
          if (!win.isDestroyed()) win.close()
        })
        return locked
      }
      return { ...locked, error: 'The field is no longer available. Close this window and try again.' }
    }
    const result = await vault.request(command)
    if (!valid(event) || (!win.isFocused() && result.status === 'unlocked')) {
      vault.lock()
      return locked
    }
    return result
  })
  web.ipc.on('entries:close', (event) => {
    if (valid(event)) win.close()
  })

  const destroy = () => closeManager(profileId)
  ctx.window.once('closed', destroy)
  win.once('closed', () => {
    open.delete(profileId)
    ctx.window.off('closed', destroy)
    clearTimeout(deadline)
    powerMonitor.off('lock-screen', lock)
    powerMonitor.off('suspend', lock)
    isolated.webRequest.onBeforeRequest(null)
    vault.lock()
  })
  web.on('render-process-gone', destroy)
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show()
      win.focus()
    }
  })
  void win.loadFile(location).catch(destroy)
}
