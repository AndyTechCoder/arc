import { shortcutCode } from '../shared/shortcutCode'
import { BrowserWindow, nativeTheme, screen, session, type BaseWindow } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { signInValues, type SignIn } from './httpChallenge'
import type { PasskeyPrompt } from './passkeyAccount'
import { sheetActionDelay } from '../shared/bridge'

// Platforms without AppKit use this sheet for HTTP authentication.
export function signInWindow(
  parent: BaseWindow,
  origin: string,
  retry: boolean,
  signal: AbortSignal,
  saved: boolean,
) {
  return signInModal<SignIn | 'saved'>(parent, signal, {
    page: 'http-auth',
    title: 'Sign In',
    height: 282 + Math.floor(origin.length / 28) * 19,
    args: [origin, retry, saved],
    answer: (name, password, choice) =>
      saved && choice === 'saved' ? 'saved' : signInValues(name, password),
  })
}

export function passkeyWindow(parent: BaseWindow, prompt: PasskeyPrompt, signal: AbortSignal) {
  return signInModal<number>(parent, signal, {
    page: 'passkey',
    title: 'Choose a passkey',
    height: Math.min(
      screen.getDisplayMatching(parent.getBounds()).workArea.height - 70,
      192 +
        Math.min(prompt.rows.length, 5) * 58 +
        Math.floor(prompt.origin.length / 32) * 20 +
        Math.floor(prompt.site.length / 32) * 20,
    ),
    args: [prompt],
    delay: sheetActionDelay,
    answer: (choice) =>
      typeof choice === 'number' &&
      Number.isInteger(choice) &&
      choice >= 0 &&
      choice < prompt.rows.length
        ? choice
        : undefined,
  })
}

// The local document has no JS, network, page preload or shell bridge.
function signInModal<T>(
  parent: BaseWindow,
  signal: AbortSignal,
  config: {
    page: 'http-auth' | 'passkey'
    title: string
    height: number
    args: unknown[]
    delay?: number
    answer: (...args: unknown[]) => T | undefined
  },
) {
  return new Promise<T | undefined>((resolve) => {
    if (signal.aborted || parent.isDestroyed()) return resolve(undefined)
    const location = join(__dirname, config.page + '.html')
    const url = pathToFileURL(location).href
    const style = pathToFileURL(join(__dirname, config.page + '.css')).href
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
      height: config.height,
      useContentSize: true,
      title: config.title,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#232325' : '#ffffff',
      webPreferences: {
        session: isolated,
        preload: join(__dirname, config.page + '.cjs'),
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
    let shown = Infinity
    function done(answer?: T) {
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
      if (key.key === 'Escape' || ((key.control || key.meta) && shortcutCode(key) === 'KeyW')) {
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
    function reveal(event: Electron.IpcMainEvent) {
      if (!valid(event) || parent.isDestroyed() || !parent.isFocused()) return cancel()
      win.show()
      shown = performance.now()
      if (config.delay) web.send('sign-in:shown', config.delay)
    }
    web.ipc.once('sign-in:ready', (event) => {
      if (!valid(event) || parent.isDestroyed() || !parent.isFocused()) return cancel()
      // The chooser is a sheet on macOS. Populate its site and list
      // before AppKit slides it in, then start the activation delay.
      if (config.page === 'passkey') web.ipc.once('sign-in:prepared', reveal)
      web.send('sign-in:origin', ...config.args)
      if (config.page === 'http-auth') reveal(event)
    })
    web.ipc.once('sign-in:done', (event, ...args: unknown[]) => {
      if (
        !valid(event) ||
        !win.isFocused() ||
        !win.isVisible() ||
        performance.now() - shown < (config.delay ?? 0)
      )
        return cancel()
      done(config.answer(...args))
    })
    void win.loadFile(location).catch(cancel)
  })
}
