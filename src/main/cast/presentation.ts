import { BrowserWindow, session, type IpcMainEvent, type WebContents, type WebFrameMain } from 'electron'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { PresentationEvent } from '../../shared/cast'
import { webURL } from '../../shared/urls'
import type { Surface } from '../display'
import { send, type WindowContext } from '../windows'

type Reason = Extract<PresentationEvent, { op: 'denied' }>['name']
export type SiteRequest = {
  id: string
  source: Surface
  frame: WebFrameMain
  url?: string
  deny: (name: Reason) => void
}
const waiting = new Map<WindowContext, SiteRequest & { timer: NodeJS.Timeout }>()

function same(guest: WebContents, frame: WebFrameMain) {
  return !guest.isDestroyed() && !frame.isDestroyed() && !frame.detached && guest.mainFrame === frame
}
function reply(guest: WebContents, frame: WebFrameMain, value: PresentationEvent) {
  if (same(guest, frame)) guest.send('arc:cast-result', value)
}
export function watchPresentation(source: Surface, available: () => boolean) {
  const { guest } = source
  guest.ipc.on('arc:cast-request', (event, values: unknown) => {
    const { ctx } = source
    const frame = event.senderFrame
    if (!frame || !same(guest, frame)) return
    const deny = (name: Reason) => reply(guest, frame, { op: 'denied', name })
    const origin = webURL(frame.url)
    if (!origin || !source.selected || !ctx.window.isFocused() || waiting.has(ctx) || !available())
      return deny('NotAllowedError')
    if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname))
      return deny('NotAllowedError')
    if (
      !Array.isArray(values) ||
      !values.length ||
      values.length > 16 ||
      !values.every((value) => typeof value === 'string' && value.length < 65536)
    )
      return deny('NotFoundError')
    // Generic web presentations load in an independent, empty session.
    // Restrict the top document to the requesting origin. Cast SDK app
    // identifiers never become navigation URLs or mirroring permissions.
    const url = values.map(webURL).find((value) => value?.origin === origin.origin)?.href
    const id = randomUUID()
    const timer = setTimeout(() => takeRequest(ctx, id)?.deny('NotAllowedError'), 5000)
    waiting.set(ctx, { source, id, frame, url, deny, timer })
    send(ctx, 'castRequest', { id, site: origin.host, guestId: guest.id, supported: !!url })
  })
}
export function cancelRequest(source: Surface) {
  const request = waiting.get(source.ctx)
  if (request?.source === source) takeRequest(source.ctx, request.id)?.deny('NotAllowedError')
}
export function takeRequest(ctx: WindowContext, id: string) {
  const prompt = waiting.get(ctx)
  if (!prompt || prompt.id !== id) return undefined
  clearTimeout(prompt.timer)
  waiting.delete(ctx)
  return prompt
}

// One user agent, two independent browsing contexts. The second document
// renders the receiver URL. The only bridge is the bounded Presentation
// API data channel between the two specific, same-origin top frames.
export function receiverPage(site: SiteRequest, stop: () => void) {
  const {
    source: { guest },
    frame,
    url,
    id,
  } = site
  if (!url || !same(guest, frame)) throw Error('The requesting page has changed.')
  const origin = new URL(url).origin
  const partition = session.fromPartition('cast-' + id, { cache: false })
  partition.setPermissionCheckHandler(() => false)
  partition.setPermissionRequestHandler((_guest, _name, callback) => callback(false))
  partition.setDisplayMediaRequestHandler((_request, callback) => callback(null))
  partition.setDevicePermissionHandler(() => false)
  partition.on('will-download', (event) => event.preventDefault())
  partition.webRequest.onBeforeRequest((details, finish) => {
    if (details.resourceType === 'mainFrame') finish({ cancel: webURL(details.url)?.origin !== origin })
    else finish({ cancel: !/^(https?:|wss?:|blob:|data:|about:)/.test(details.url) })
  })
  const win = new BrowserWindow({
    show: false,
    frame: false,
    useContentSize: true,
    width: 1280,
    height: 720,
    skipTaskbar: true,
    focusable: false,
    hiddenInMissionControl: true,
    fullscreenable: false,
    webPreferences: {
      session: partition,
      preload: join(__dirname, 'receiver.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      disableDialogs: true,
      webviewTag: false,
      backgroundThrottling: false,
      disableHtmlFullscreenWindowResize: true,
    },
  })
  const contents = win.webContents
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.on('will-redirect', (event, target, _same, top) => {
    if (top && webURL(target)?.origin !== origin) event.preventDefault()
  })
  let disposed = false
  let connected = false
  let target: WebFrameMain | undefined
  let until = 0
  let quota = 0
  let count = 0
  let reason: 'close' | 'terminate' = 'terminate'
  const abort = () => {
    if (!disposed) stop()
  }
  contents.once('render-process-gone', abort)
  contents.once('destroyed', abort)
  function route(event: IpcMainEvent, message: PresentationEvent) {
    if (!connected || disposed || !target || !same(guest, frame) || !same(contents, target)) return
    const from = event.senderFrame
    if (from !== frame && from !== target) return
    if (message?.op === 'terminate' || message?.op === 'close') {
      reason = message.op
      return stop()
    }
    if (message?.op !== 'data' || !message.value || typeof message.value !== 'object') return
    const { value } = message
    const text = 'text' in value
    const data = text ? value.text : value.bytes
    if (
      typeof data !== 'string' ||
      data.length > (text ? 65536 : 87384) ||
      (!text && !/^[a-zA-Z0-9+/]*={0,2}$/.test(data))
    )
      return
    const now = Date.now()
    if (now > until) {
      quota = 1048576
      count = 160
      until = now + 1000
    }
    if (--count < 0 || (quota -= data.length) < 0) return stop()
    const destination = from === target ? guest : contents
    destination.send('arc:cast-result', { op: 'data', value: text ? { text: data } : { bytes: data } })
  }
  const loaded = contents.loadURL(url).then(
    () => {
      if (disposed || contents.isDestroyed() || webURL(contents.getURL())?.origin !== origin)
        return false
      target = contents.mainFrame
      contents.once('did-navigate', abort)
      return true
    },
    () => false,
  )
  function connect() {
    if (connected || disposed || !target || !same(guest, frame) || !same(contents, target))
      return abort()
    connected = true
    guest.ipc.on('arc:cast-link', route)
    contents.ipc.on('arc:cast-link', route)
    const value: PresentationEvent = { op: 'connected', url: url!, id }
    reply(contents, target, value)
    reply(guest, frame, value)
  }
  function close() {
    if (disposed) return
    disposed = true
    if (!guest.isDestroyed()) guest.ipc.off('arc:cast-link', route)
    if (connected) reply(guest, frame, { op: reason })
    else site.deny('OperationError')
    if (!win.isDestroyed()) win.destroy()
    void partition.clearStorageData().catch(() => {})
  }
  return { contents, loaded, connect, close }
}
