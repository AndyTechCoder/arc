import { BrowserWindow, session, type NativeImage, type Session } from 'electron'
import type { Requests } from '../shared/bridge'
import { liveFrame, validLayout, type CapturedViewport, type CaptureLayout } from '../shared/capture'
import { webURL } from '../shared/urls'
import type { WindowContext } from './windows'
import { send } from './windows'
import { installBlocker } from './filters'

// Capture the CSS viewport in the same guest as the bitmap. It can be a
// different size than the screen rectangle at a non-default site zoom.
export async function captureViewport(wc: Electron.WebContents): Promise<CapturedViewport | undefined> {
  if (!webURL(wc.getURL())) return
  const frame = wc.mainFrame
  const result = await wc.executeJavaScriptInIsolatedWorld(401, [
    {
      code: '({viewport:{width:window.innerWidth,height:window.innerHeight},scroll:{x:window.scrollX,y:window.scrollY}})',
    },
  ])
  return !wc.isDestroyed() && frame === wc.mainFrame ? result : undefined
}

interface Card {
  doc: string
  item: string
  close: () => void
  click: (x: number, y: number) => void
  refresh: () => void
}
const cards = new WeakMap<WindowContext, Map<string, Card>>()
const available: Session[] = []

function isolatedSession(ctx: WindowContext, profileId: string) {
  let ses = available.pop()
  if (!ses) {
    ses = session.fromPartition('easel-' + crypto.randomUUID(), { cache: false })
    ses.setPermissionRequestHandler((_wc, _name, allow) => allow(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    ses.setDisplayMediaRequestHandler((_request, reply) => reply({}))
    ses.on('will-download', (event) => event.preventDefault())
  }
  installBlocker(ses, ctx.store, profileId)
  return ses
}

function release(ses: Session) {
  ses.webRequest.onBeforeRequest(null)
  void Promise.all([ses.closeAllConnections(), ses.clearData(), ses.clearAuthCache(), ses.clearCache()])
    .then(() => {
      if (available.length < 8) available.push(ses)
    })
    .catch(() => {})
}

// Live views belong to one editor and one captured object. They get no
// application bridge, profile cookies, extension access or disk partition.
// Switching back and closing the editor both drop all runtime state.
export function liveCapture(ctx: WindowContext, action: Requests['liveCapture'][0]): string | undefined {
  const { window, options, store } = ctx
  if (options.mode !== 'browser' || window.isDestroyed()) return
  const open = cards.get(ctx) ?? new Map<string, Card>()
  if (action.op !== 'start') {
    const entry = open.get(action.token)
    if (!entry) return
    if (action.op === 'stop') entry.close()
    if (action.op === 'press') entry.click(action.x, action.y)
    if (action.op === 'reload') entry.refresh()
    return
  }
  const { doc, item } = action
  const board = store.data.docs[doc]
  if (board?.type !== 'easel') return
  const source = board.objects.find((o) => o.id === item && o.kind === 'image')?.source
  if (!source || !webURL(source.url) || !validLayout(source)) return
  const url = source.url
  const origin = new URL(url).origin
  for (const card of open.values()) if (card.doc === doc && card.item === item) card.close()
  if (open.size >= 4) throw Error('Up to four websites can be live at a time in this window.')
  cards.set(ctx, open)
  const token = crypto.randomUUID()
  const layout: CaptureLayout = source
  const { width, height, ratio, crop } = liveFrame(layout)
  const partition = isolatedSession(ctx, board.profileId)
  const host = new BrowserWindow({
    width,
    height,
    frame: false,
    show: false,
    focusable: false,
    skipTaskbar: true,
    useContentSize: true,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      session: partition,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      disableDialogs: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: false,
      autoplayPolicy: 'user-gesture-required',
      navigateOnDragDrop: false,
      offscreen: { useSharedTexture: false, deviceScaleFactor: 1 },
    },
  })
  const wc = host.webContents
  let ready = false,
    closed = false,
    started = false,
    gestureUntil = 0
  let last: Buffer | undefined
  let loading: NodeJS.Timeout | undefined
  let pending: NodeJS.Timeout | undefined
  let nextFrame = 0
  const valid = () => {
    if (closed || window.isDestroyed() || host.isDestroyed()) return false
    const d = store.data.docs[doc]
    return (
      d?.type === 'easel' &&
      d.profileId === board.profileId &&
      d.objects.some((o) => o.id === item && o.source?.url === url)
    )
  }
  function cleanup() {
    if (closed) return
    closed = true
    clearTimeout(loading)
    clearTimeout(pending)
    open.delete(token)
    window.off('closed', close)
    if (!window.isDestroyed()) window.webContents.off('render-process-gone', close)
    if (!host.isDestroyed()) host.destroy()
    release(partition)
  }
  function close() {
    cleanup()
  }
  function fail() {
    if (closed) return
    send(ctx, 'liveImage', { token, error: true })
    cleanup()
  }
  function deliver(image: NativeImage) {
    if (!valid()) {
      cleanup()
      return
    }
    if (!ready || image.isEmpty()) return
    const now = Date.now()
    if (now < nextFrame) {
      pending ??= setTimeout(() => {
        pending = undefined
        if (valid()) wc.invalidate()
      }, nextFrame - now)
      return
    }
    nextFrame = now + 600
    const size = image.getSize()
    if (!size.width || !size.height) return
    const x = Math.min(size.width - 1, Math.round((size.width * crop.x) / width))
    const y = Math.min(size.height - 1, Math.round((size.height * crop.y) / height))
    const w = Math.min(size.width - x, Math.max(1, Math.round((size.width * crop.width) / width)))
    const h = Math.min(size.height - y, Math.max(1, Math.round((size.height * crop.height) / height)))
    const region = image.crop({ x, y, width: w, height: h })
    if (region.isEmpty()) return
    const small =
      Math.max(w, h) > 1600 ? region.resize(w > h ? { width: 1600 } : { height: 1600 }) : region
    const bytes = small.toPNG()
    if (last?.equals(bytes)) return
    last = bytes
    send(ctx, 'liveImage', { token, image: 'data:image/png;base64,' + bytes.toString('base64') })
  }
  function click(x: number, y: number) {
    if (!valid() || !ready || ![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) return
    const pt = {
      x: crop.x + Math.round(x * (crop.width - 1)),
      y: crop.y + Math.round(y * (crop.height - 1)),
    }
    gestureUntil = Date.now() + 650
    nextFrame = 0
    wc.sendInputEvent({ type: 'mouseMove', ...pt })
    wc.sendInputEvent({ type: 'mouseDown', ...pt, button: 'left', clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', ...pt, button: 'left', clickCount: 1 })
  }
  function follow(address: string) {
    if (!valid() || Date.now() > gestureUntil || !webURL(address)) return
    gestureUntil = 0
    send(ctx, 'link', { url: address, where: 'foreground' })
  }
  function refresh() {
    if (!valid()) {
      cleanup()
      return
    }
    ready = false
    started = false
    gestureUntil = 0
    clearTimeout(loading)
    loading = setTimeout(fail, 20_000)
    void wc.loadURL(url).catch(() => {
      if (!started) fail()
    })
  }
  open.set(token, { doc, item, click, close, refresh })
  window.once('closed', close)
  window.webContents.once('render-process-gone', close)
  host.once('closed', close)
  wc.setAudioMuted(true)
  wc.setFrameRate(3)
  wc.on('render-process-gone', fail)
  wc.on('will-prevent-unload', (e) => e.preventDefault())
  wc.on('will-attach-webview', (e) => e.preventDefault())
  wc.on('will-navigate', (event, address) => {
    event.preventDefault()
    follow(address)
  })
  wc.on('will-redirect', (event, address, _inPlace, main) => {
    if (main && webURL(address)?.origin !== origin) {
      event.preventDefault()
      fail()
    }
  })
  wc.setWindowOpenHandler(({ url }) => {
    follow(url)
    return { action: 'deny' }
  })
  wc.on('paint', (_e, _changed, image) => {
    try {
      deliver(image)
    } catch {
      fail()
    }
  })
  wc.on('did-finish-load', () => {
    if (!valid() || webURL(wc.getURL())?.origin !== origin) {
      fail()
      return
    }
    started = true
    clearTimeout(loading)
    wc.setZoomFactor(ratio)
    const { x, y } = layout.scroll
    void wc
      .executeJavaScriptInIsolatedWorld(401, [
        {
          code:
            'window.scrollTo({top:' +
            y +
            ',left:' +
            x +
            ',behavior:"instant"}); new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
        },
      ])
      .then(() => {
        if (!valid()) return
        ready = true
        nextFrame = 0
        wc.invalidate()
      })
      .catch(fail)
  })
  refresh()
  return token
}
