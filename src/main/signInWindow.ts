import { BrowserWindow, nativeTheme, session, type BaseWindow } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { signInValues, type SignIn } from './httpChallenge'

// Platforms without AppKit use a separate modal and memory partition.
// The local document has no JS, network, page preload or shell bridge.
export function signInWindow(parent: BaseWindow, origin: string, retry: boolean, signal: AbortSignal) {
  return new Promise<SignIn | undefined>((resolve) => {
    if (signal.aborted || parent.isDestroyed()) return resolve(undefined)
    const location = join(__dirname, 'http-auth.html')
    const url = pathToFileURL(location).href
    const style = pathToFileURL(join(__dirname, 'http-auth.css')).href
    const isolated = session.fromPartition('sign-in-' + crypto.randomUUID(), { cache: false })
    isolated.setPermissionCheckHandler(() => false)
    isolated.setPermissionRequestHandler((_w, _p, done) => done(false))
    isolated.webRequest.onBeforeRequest((request, done) =>
      done({ cancel: request.url !== url && request.url !== style }),
    )
    isolated.on('will-download', (event) => event.preventDefault())
    const win = new BrowserWindow({
      parent,
      modal: true,
      show: false,
      autoHideMenuBar: true,
      // Keep every line of a long ASCII hostname above both controls.
      width: 422,
      height: 282 + Math.floor(origin.length / 28) * 19,
      useContentSize: true,
      title: 'Sign In',
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#232325' : '#ffffff',
      webPreferences: {
        session: isolated,
        preload: join(__dirname, 'http-auth.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        devTools: false,
        spellcheck: false,
        disableDialogs: true,
      },
    })
    win.setMenu(null)
    if (process.platform === 'win32') win.setContentProtection(true)
    const web = win.webContents
    const cancel = () => done()
    let finished = false
    function done(answer?: SignIn) {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', cancel)
      if (!win.isDestroyed()) win.destroy()
      resolve(answer)
    }
    signal.addEventListener('abort', cancel, { once: true })
    win.once('closed', cancel)
    web.once('render-process-gone', cancel)
    web.setWindowOpenHandler(() => ({ action: 'deny' }))
    web.on('will-navigate', (event) => event.preventDefault())
    web.on('will-attach-webview', (event) => event.preventDefault())
    web.on('before-input-event', (event, key) => {
      if (key.type !== 'keyDown' || key.isComposing) return
      if (key.key === 'Escape' || (key.control && key.code === 'KeyW')) {
        event.preventDefault()
        cancel()
      }
    })
    const valid = (event: Electron.IpcMainEvent) =>
      !finished &&
      !web.isDestroyed() &&
      event.sender === web &&
      event.senderFrame === web.mainFrame &&
      web.getURL() === url
    web.ipc.once('sign-in:ready', (event) => {
      if (!valid(event) || parent.isDestroyed() || !parent.isFocused()) return cancel()
      web.send('sign-in:origin', origin, retry)
      win.show()
    })
    web.ipc.once('sign-in:done', (event, username: unknown, password: unknown) => {
      if (!valid(event) || !win.isFocused() || !win.isVisible()) return cancel()
      done(signInValues(username, password))
    })
    void win.loadFile(location).catch(cancel)
  })
}
