import {
  desktopCapturer,
  type DesktopCapturerSource,
  type WebContents,
  type IpcMainEvent,
} from 'electron'
import { randomUUID } from 'node:crypto'
import { webURL } from '../../shared/urls'
import type { CastAction, CastEncoding, CastFrame } from '../../shared/cast'
import { safeLabel, type Presentation, type ShareSource } from '../../shared/display'
import { send, whenMoved, type WindowContext } from '../windows'
import type { Surface } from '../display'
import { connectDevice, discover } from './provider'
import {
  takeRequest,
  cancelRequest,
  receiverPage,
  watchPresentation,
  type SiteRequest,
} from './presentation'

type Choice = { id: string; name: string; address: string; expires: number }
type Picker = {
  id: string
  source: Surface
  site?: SiteRequest
  valid: () => boolean
  close: () => void
  devices: Map<string, Choice>
  screens: Map<string, DesktopCapturerSource>
}
type Route = {
  info: Presentation
  stop: () => void
  pending: boolean
  grant: (callback: (streams: Electron.Streams | null) => void) => void
}
const pickers = new Map<WindowContext, Picker>()
const routes = new Map<WebContents, Route>()

export function watchCasting(source: Surface) {
  watchPresentation(source, () => !pickers.has(source.ctx) && !routes.has(source.ctx.window.webContents))
}

function browse(id: string, source: Surface, site?: SiteRequest) {
  const { guest, ctx } = source
  if (!source.selected || !ctx.window.isFocused() || guest.isDestroyed() || !webURL(guest.getURL()))
    return false
  pickers.get(ctx)?.close()
  const shell = ctx.window.webContents
  const frame = guest.mainFrame
  const devices = new Map<string, Choice>()
  const screens = new Map<string, DesktopCapturerSource>()
  const picker: Picker = { id, source, devices, screens, close, valid, site }
  let discovery: (() => void) | undefined
  let unavailable = false
  function valid() {
    return (
      pickers.get(ctx) === picker &&
      source.selected &&
      !ctx.window.isDestroyed() &&
      ctx.window.isFocused() &&
      !guest.isDestroyed() &&
      !frame.isDestroyed() &&
      !frame.detached &&
      guest.mainFrame === frame
    )
  }
  function publish() {
    if (pickers.get(ctx) !== picker) return
    const items = Array.from(devices.values(), ({ id, name }) => ({ id, name }))
    items.sort((a, b) => a.name.localeCompare(b.name))
    send(ctx, 'castDevices', { id, devices: items, unavailable })
  }
  function close() {
    if (pickers.get(ctx) !== picker) return
    pickers.delete(ctx)
    picker.site?.deny(devices.size && picker.site.url ? 'NotAllowedError' : 'NotFoundError')
    clearTimeout(lifetime)
    clearInterval(expire)
    discovery?.()
    guest.off('did-navigate', close)
    guest.off('destroyed', close)
    guest.off('render-process-gone', close)
    shell.off('destroyed', close)
    shell.off('render-process-gone', close)
    shell.off('did-navigate', close)
    if (!shell.isDestroyed()) send(ctx, 'castDismiss', id)
  }
  const lifetime = setTimeout(close, 120000)
  const expire = setInterval(() => {
    let dirty = false
    for (const [addr, entry] of devices)
      if (entry.expires <= Date.now()) {
        devices.delete(addr)
        dirty = true
      }
    if (dirty) publish()
  }, 1000)
  pickers.set(ctx, picker)
  guest.once('did-navigate', close)
  guest.once('destroyed', close)
  guest.once('render-process-gone', close)
  shell.once('destroyed', close)
  shell.once('render-process-gone', close)
  shell.once('did-navigate', close)
  const failed = () => {
    unavailable = true
    devices.clear()
    publish()
  }
  try {
    discovery = discover(({ address, name, ttl }) => {
      const old = devices.get(address)
      if (!old && devices.size >= 64) return
      if (ttl <= 0) devices.delete(address)
      else
        devices.set(address, {
          address,
          name,
          id: old?.id ?? randomUUID(),
          expires: Date.now() + ttl * 1000,
        })
      if (old?.name !== name || ttl <= 0) publish()
    }, failed)
  } catch {
    failed()
  }
  return true
}

export function lostSelection(surface: Surface) {
  cancelRequest(surface)
  const picker = pickers.get(surface.ctx)
  if (picker?.source === surface) picker.close()
}

async function screens(picker: Picker) {
  try {
    const items = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: 236, height: 142 },
    })
    if (!picker.valid()) return []
    picker.screens.clear()
    return items.slice(0, 16).map((source, index) => {
      const id = randomUUID()
      picker.screens.set(id, source)
      return {
        id,
        name: safeLabel(source.name) || 'Screen ' + (index + 1),
        image: source.thumbnail.isEmpty() ? undefined : source.thumbnail.toDataURL(),
      }
    })
  } catch {
    return []
  }
}

export async function castAction(
  ctx: WindowContext,
  action: CastAction,
  selected: Surface | undefined,
  busy: boolean,
  redraw: () => void,
): Promise<boolean | ShareSource[]> {
  if (!action || typeof action.id !== 'string' || !action.id || action.id.length > 64) return false
  if (action.op === 'open') {
    const site = takeRequest(ctx, action.id)
    if (
      selected &&
      selected.ctx === ctx &&
      (!site || (site.source === selected && site.frame === selected.guest.mainFrame)) &&
      browse(action.id, selected, site)
    )
      return true
    site?.deny('NotAllowedError')
    return false
  }
  if (action.op === 'close') takeRequest(ctx, action.id)?.deny('NotAllowedError')
  const picker = pickers.get(ctx)
  if (!picker || action.id !== picker.id) return false
  if (action.op === 'close') {
    picker.close()
    return true
  }
  if (!picker.valid()) return false
  if (action.op === 'screens') return screens(picker)
  if (action.op !== 'start' || busy || routes.has(ctx.window.webContents)) return false
  const device = [...picker.devices.values()].find(
    (d) => d.id === action.device && d.expires > Date.now(),
  )
  const screen = action.screen === undefined ? undefined : picker.screens.get(action.screen)
  if (!device || (action.screen !== undefined && !screen)) return false
  const site = action.site ? picker.site : undefined
  if (action.site && (!site?.url || screen)) return false
  if (site) picker.site = undefined
  picker.close()
  start(picker.source, device, screen, redraw, site)
  return true
}

// A user gesture starts the browser's native request. Hold its callback
// until both the device proof and the media negotiation succeed. A route
// can issue exactly one grant for the original tab or a chosen monitor.
function start(
  source: Surface,
  device: Choice,
  screen: DesktopCapturerSource | undefined,
  redraw: () => void,
  site?: SiteRequest,
) {
  const { guest, ctx } = source
  const shell = ctx.window.webContents
  const frame = guest.mainFrame
  const id = randomUUID()
  const info: Presentation = {
    id,
    kind: screen ? 'screen' : 'tab',
    name: screen ? safeLabel(screen.name) : safeLabel(guest.getTitle()),
    origin: site ? new URL(frame.url).origin : '',
    requestingPage: site ? source.pageId : undefined,
    sharedPage: screen || site ? undefined : source.pageId,
    casting: { device: device.name, connecting: true, site: site ? new URL(frame.url).host : undefined },
  }
  let connection: ReturnType<typeof connectDevice> | undefined
  let complete: ((streams: Electron.Streams | null) => void) | undefined
  let encoding: CastEncoding | undefined
  let receiver: ReturnType<typeof receiverPage> | undefined
  let preparing = false
  let capturing = false
  let sent = false
  const grant = (callback: (s: Electron.Streams | null) => void) => {
    complete = callback
    begin()
  }
  const route: Route = { info, pending: true, stop, grant }
  routes.set(shell, route)
  // Route controls, the receiver and its one-use encoder grant belong
  // to this shell. A different owner must choose the device again.
  const unregister = whenMoved(guest, stop)
  const timeout = setTimeout(() => end('Couldn’t start casting.'), 35000)
  function begin() {
    if (!encoding || !complete || routes.get(shell) !== route) return
    if (
      guest.isDestroyed() ||
      frame.isDestroyed() ||
      frame.detached ||
      guest.mainFrame !== frame ||
      shell.isDestroyed() ||
      !source.selected ||
      !ctx.window.isFocused()
    )
      return stop()
    if (site && !receiver) {
      try {
        receiver = receiverPage(site, stop)
        preparing = true
        void receiver.loaded.then((ok) => {
          preparing = false
          if (!ok) end('Couldn’t load the presentation.')
          else begin()
        })
      } catch {
        end('Couldn’t start the presentation.')
      }
      return
    }
    if (preparing) return
    if (receiver?.contents.isDestroyed()) return stop()
    const done = complete
    complete = undefined
    route.pending = false
    capturing = true
    shell.send('arc:cast-encode', id, encoding)
    if (screen) done({ video: screen })
    else {
      const view = receiver?.contents.mainFrame ?? frame
      done(encoding.audioBitrate ? { video: view, audio: view } : { video: view })
      for (const wait of [80, 360, 1300]) setTimeout(refresh, wait).unref()
    }
  }
  function refresh() {
    if (routes.get(shell) !== route || shell.isDestroyed() || !capturing) return
    shell.send('arc:cast-refresh', id)
    const view = receiver?.contents ?? guest
    if (!screen && !view.isDestroyed() && view.isBeingCaptured()) view.invalidate()
  }
  function sample(event: IpcMainEvent, ticket: string, value: CastFrame | undefined, sentAt: number) {
    if (event.senderFrame !== shell.mainFrame || ticket !== id) return
    if (!value) return end(capturing && sent ? undefined : 'Couldn’t capture this source.')
    if (
      !capturing ||
      !connection ||
      !(value.data instanceof Uint8Array) ||
      !value.data.length ||
      value.data.byteLength > 2097152 ||
      typeof value.time !== 'number' ||
      !Number.isFinite(value.time) ||
      !Number.isFinite(sentAt) ||
      typeof value.key !== 'boolean' ||
      (value.kind !== 'video' && value.kind !== 'audio')
    )
      return
    if (!connection.frame(value, sentAt)) return
    if (!sent && value.kind === 'video' && value.key) {
      sent = true
      clearTimeout(timeout)
      info.casting!.connecting = false
      receiver?.connect()
      redraw()
    }
  }
  function stop() {
    end()
  }
  function end(error?: string) {
    if (routes.get(shell) !== route) return
    routes.delete(shell)
    unregister()
    clearTimeout(timeout)
    connection?.stop()
    if (receiver) receiver.close()
    else site?.deny('OperationError')
    guest.off('destroyed', stop)
    guest.off('did-navigate', stop)
    guest.off('render-process-gone', stop)
    shell.off('destroyed', stop)
    shell.off('did-navigate', stop)
    shell.off('render-process-gone', stop)
    if (!shell.isDestroyed()) {
      shell.ipc.off('arc:cast-sample', sample)
      shell.send('arc:cast-release', id)
      if (error) send(ctx, 'toast', error)
      redraw()
    }
    complete?.(null)
    complete = undefined
  }
  guest.once('destroyed', stop)
  guest.once('did-navigate', stop)
  guest.once('render-process-gone', stop)
  shell.once('destroyed', stop)
  shell.once('did-navigate', stop)
  shell.once('render-process-gone', stop)
  shell.ipc.on('arc:cast-sample', sample)
  redraw()
  try {
    connection = connectDevice(device.address, !screen, {
      ready: (result) => {
        encoding = result
        begin()
      },
      closed: end,
      refresh,
    })
    shell.send('arc:cast-capture', id, !screen)
  } catch {
    end('Couldn’t connect to this device.')
  }
}

export function castStatus(ctx: WindowContext) {
  return routes.get(ctx.window.webContents)?.info
}
export function stopCast(ctx: WindowContext, id: string) {
  const route = routes.get(ctx.window.webContents)
  if (route?.info.id === id) route.stop()
}
export function waitingForCast(shell: WebContents) {
  return routes.get(shell)?.pending
}
export function castGrant(
  shell: WebContents,
  request: Electron.DisplayMediaRequestHandlerHandlerRequest,
  callback: (s: Electron.Streams | null) => void,
) {
  const route = routes.get(shell)
  if (
    !route?.pending ||
    !request.userGesture ||
    !request.videoRequested ||
    request.audioRequested !== (route.info.kind === 'tab')
  )
    return callback(null)
  const grant = route.grant
  route.grant = (cb) => cb(null)
  grant(callback)
}
