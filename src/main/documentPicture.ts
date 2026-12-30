import {
  BrowserWindow,
  WebContentsView,
  type WebContents,
  type WebPreferences,
  type HandlerDetails,
  type WindowOpenHandlerResponse,
} from 'electron'
import { join } from 'node:path'
import { headerHeight, validDocumentPicture, type DocumentPicture } from '../shared/documentPicture'
import { webURL } from '../shared/urls'
import { whenDestroyed, fromGuest, send } from './windows'
import { placeDocument, followDocument } from './documentMotion'
import { watchMeetChat } from './meetChat'
import { pictureMenu } from './pictureMenu'

type Ticket = DocumentPicture & { name: string; origin: string; expires: number; automatic: boolean }
type Panel = { guest: WebContents; close: () => void; automatic: boolean }
type Call = {
  granted: boolean
  live: boolean
  handler: boolean
  opportunity?: { id: string; expires: number }
}
const calls = new WeakMap<WebContents, Call>()
let active: Panel | undefined

export function callInProgress(guest: WebContents) {
  return !!active || !!calls.get(guest)?.live
}

// Permission alone is insufficient. A tab also needs a live microphone or
// camera and an installed Media Session handler. Never synthesize transient
// activation in the website just to let it show its own call controls.
export function noteCallPermission(guest: WebContents) {
  const call = calls.get(guest)
  if (call) call.granted = true
}

export function documentPictureFocus(guest: WebContents, visible: boolean, auto: boolean) {
  const call = calls.get(guest)
  if (!call) return false
  call.opportunity = undefined
  if (visible || !auto) {
    if (active?.guest === guest && active.automatic) active.close()
    return false
  }
  if (active) return true
  if (guest.isDestroyed() || guest.isLoadingMainFrame() || !call.granted || !call.live || !call.handler)
    return false
  const id = crypto.randomUUID()
  call.opportunity = { id, expires: performance.now() + 1000 }
  guest.send('arc:call-picture', id)
  return true
}

// A same-origin window owns the site's content. A separate trusted surface
// owns the title and the two exit controls. The child cannot navigate the
// header, request a popup of its own, or draw over the site label.
function showPicture(guest: WebContents, child: WebContents, prefs: WebPreferences, ticket: Ticket) {
  const ctx = fromGuest(guest)
  if (!ctx || ctx.window.isDestroyed() || webURL(guest.getURL())?.origin !== ticket.origin) {
    child.close()
    return
  }
  active?.close()
  const host = new URL(ticket.origin).host
  const win = new BrowserWindow({
    ...placeDocument(ctx, guest, ticket),
    frame: false,
    show: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    fullscreenable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    acceptFirstMouse: true,
    title: 'Picture in Picture',
    backgroundColor: '#212123',
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      partition: 'arc-picture-controls',
      preload: join(__dirname, 'document-picture.cjs'),
    },
  })
  win.setMenu(null)
  win.setAlwaysOnTop(true, 'floating')
  pictureMenu(guest, win, (enabled) => {
    win.setAlwaysOnTop(enabled, 'floating')
    return true
  })
  if (process.platform === 'darwin')
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
  const stopMotion = followDocument(win, guest, ticket.origin)
  const header = win.webContents
  header.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
  header.session.setPermissionCheckHandler(() => false)
  header.setWindowOpenHandler(() => ({ action: 'deny' }))
  header.on('will-navigate', (event) => event.preventDefault())
  const view = new WebContentsView({ webContents: child, webPreferences: prefs })
  win.contentView.addChildView(view)
  const layout = () => {
    if (win.isDestroyed() || child.isDestroyed()) return
    const [width, height] = win.getContentSize()
    view.setBounds({ x: 0, y: headerHeight, width, height: Math.max(1, height - headerHeight) })
  }
  layout()
  win.on('resize', layout)
  let closed = false
  function close() {
    if (closed) return
    closed = true
    stopMotion()
    if (active?.close === close) active = undefined
    if (!win.isDestroyed()) {
      if (!child.isDestroyed()) win.contentView.removeChildView(view)
      win.destroy()
    }
    if (!child.isDestroyed()) child.close({ waitForBeforeUnload: false })
  }
  active = { guest, close, automatic: ticket.automatic }
  win.on('close', (event) => {
    event.preventDefault()
    close()
  })
  win.once('closed', close)
  child.once('destroyed', close)
  // A script in the site cannot move, resize or obscure the trusted header.
  child.on('content-bounds-updated', (e) => e.preventDefault())
  child.on('will-navigate', (e) => e.preventDefault())
  child.on('will-redirect', (e) => e.preventDefault())
  child.setWindowOpenHandler(() => ({ action: 'deny' }))
  child.on('did-start-navigation', (_event, url, inPlace, main) => {
    if (main && !inPlace && url !== 'about:blank') close()
  })
  for (const wc of [header, child])
    wc.on('before-input-event', (e, key) => {
      if (
        key.type === 'keyDown' &&
        key.key.toLowerCase() === 'w' &&
        (process.platform === 'darwin' ? key.meta : key.control) &&
        !key.alt &&
        !key.shift
      ) {
        e.preventDefault()
        close()
      }
    })
  let toggleChat: (() => void) | undefined
  header.ipc.on('arc:document-control', (event, action) => {
    if (closed || event.senderFrame !== header.mainFrame) return
    if (action === 'chat') return toggleChat?.()
    if (action === 'back' && ticket.back) {
      const owner = fromGuest(guest)
      if (owner && !owner.window.isDestroyed()) {
        owner.window.show()
        owner.window.focus()
        send(owner, 'showPlayerTab', guest.id)
      }
    } else if (action !== 'close') return
    close()
  })
  void win
    .loadFile(join(__dirname, 'document-picture.html'), {
      query: { host, back: ticket.back ? '1' : '0' },
    })
    .then(() => {
      if (closed) return
      if (ticket.origin === 'https://meet.google.com') toggleChat = watchMeetChat(child, header)
      win.showInactive()
    }, close)
}

export function watchDocumentPicture(guest: WebContents, visible: () => boolean) {
  let ticket: Ticket | undefined
  const call: Call = { granted: false, live: false, handler: false }
  calls.set(guest, call)
  const reset = () => {
    ticket = undefined
    call.granted = call.live = call.handler = false
    call.opportunity = undefined
    if (active?.guest === guest) active.close()
  }
  whenDestroyed(guest, reset)
  guest.on('render-process-gone', reset)
  guest.on('did-start-navigation', (_event, _url, inPlace, main) => {
    if (main && !inPlace) reset()
  })
  guest.ipc.on('arc:call-availability', (event, live, handler) => {
    if (guest.isDestroyed() || event.senderFrame !== guest.mainFrame) return
    call.live = live === true
    call.handler = handler === true
    if (!call.live || !call.handler) call.opportunity = undefined
    if (!call.live && active?.guest === guest && active.automatic) active.close()
  })
  guest.ipc.on('arc:document-picture', (event, value: DocumentPicture, id?: string) => {
    const automatic =
      !!id &&
      !active &&
      !visible() &&
      call.granted &&
      call.live &&
      call.handler &&
      call.opportunity?.id === id &&
      call.opportunity.expires >= performance.now()
    if (
      guest.isDestroyed() ||
      event.senderFrame !== guest.mainFrame ||
      (!visible() && !automatic) ||
      !validDocumentPicture(value)
    ) {
      event.returnValue = ''
      return
    }
    const origin = webURL(guest.getURL())?.origin
    if (!origin) {
      event.returnValue = ''
      return
    }
    const name = 'arc-doc-' + crypto.randomUUID()
    call.opportunity = undefined
    ticket = { ...value, origin, name, automatic, expires: performance.now() + 1000 }
    event.returnValue = name
  })
  return (details: HandlerDetails): WindowOpenHandlerResponse | undefined => {
    // Unhandled native Document PiP requests would otherwise stall a page
    // in Electron 45. Ordinary about:blank tabs keep their usual path.
    if (details.url === 'about:blank' && details.disposition === 'other') return { action: 'deny' }
    if (!/^arc-doc-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(details.frameName)) return
    const next = ticket
    ticket = undefined
    if (
      !next ||
      (next.automatic ? !!active || visible() || !call.live || !call.granted : !visible()) ||
      details.frameName !== next.name ||
      details.url !== 'about:blank' ||
      details.disposition !== 'new-window' ||
      details.postBody ||
      next.expires < performance.now() ||
      webURL(guest.getURL())?.origin !== next.origin
    )
      return { action: 'deny' }
    const prefs: WebPreferences = {
      session: guest.session,
      nodeIntegration: false,
      sandbox: true,
      nodeIntegrationInSubFrames: false,
      contextIsolation: true,
      webviewTag: false,
      webSecurity: true,
      preload: undefined,
      safeDialogs: true,
      disableHtmlFullscreenWindowResize: true,
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { webPreferences: prefs },
      createWindow: (options) => {
        const child = (options as { webContents: WebContents }).webContents
        showPicture(guest, child, prefs, next)
        return child
      },
    }
  }
}
