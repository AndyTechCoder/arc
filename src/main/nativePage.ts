import {
  app,
  WebContentsView,
  View,
  type WebPreferences,
  type WebContents,
  type BaseWindow,
  type WebFrameMain,
} from 'electron'
import type {
  PageRequest,
  PageKey,
  PageUpdate,
  PageState,
  PageFind,
  PageLocation,
} from '../shared/nativePage'
import type { WindowOptions } from '../shared/bridge'
import { watchFocusHighlight } from './focusHighlight'
import { paintedFrame } from './paint'
import { stepPageHistory } from './navigationGuest'
import { sheetActive } from './sheets'
import { reloadPage } from './resubmission'
import { canFocusChild, closingControls, focusChild, foreground } from './desktopFrame'
import { webURL } from '../shared/urls'
import { moveGuest, send, type WindowContext } from './windows'

const pages = new Map<number, NativePage>()
const observed = new WeakSet<BaseWindow>()
export const nativeMode = (mode: WindowOptions['mode']) =>
  mode !== 'settings' && process.env.ARC_NATIVE_PAGES !== '0'
export const nativeEnabled = (ctx: WindowContext) => nativeMode(ctx.options.mode)

function track(win: BaseWindow) {
  if (observed.has(win)) return
  observed.add(win)
  win.once('closed', () => {
    for (const page of pages.values()) if (page.owner.window === win) page.dispose()
  })
}
class NativePage {
  readonly clip = new View()
  readonly view: WebContentsView
  readonly guest: WebContents
  key: PageKey
  ready = false
  documentVersion = 0
  mounted = false
  begin?: () => void
  private claimTimer?: NodeJS.Timeout
  private clearHighlight?: () => void
  private failure?: Pick<PageUpdate, 'name' | 'data'>
  private httpResponseCode = -1
  last?: PageLocation
  underlay = false
  layer?: WebFrameMain
  info = new Map<string, unknown>()
  style?: { text: string; key?: string }
  script = ''
  constructor(
    public owner: WindowContext,
    prefs: WebPreferences,
    child?: WebContents,
  ) {
    // Electron reapplies the view preferences when adopting a child.
    // An empty dictionary would drop the isolated preload and its input handlers.
    this.view = new WebContentsView(
      child ? { webContents: child, webPreferences: prefs } : { webPreferences: prefs },
    )
    // Establish a composited parent even with zero blur. Without its own
    // layer the rounded clip paints over siblings but does not mask the
    // WebContentsView's separately composited surface.
    this.clip.setBackgroundBlur(0)
    this.clip.addChildView(this.view)
    const guest = (this.guest = this.view.webContents)
    this.key = { id: guest.id, token: crypto.randomUUID() }
    pages.set(guest.id, this)
    if (child) {
      // Electron emits close just before destroying a script-opened
      // WebContents. A normal tab disposal has already left the map.
      // A close or rejected sidebar edit can beat the renderer's reply.
      this.claimTimer = setTimeout(() => {
        if (!this.mounted && pages.get(this.key.id) === this) this.dispose()
      }, 15000).unref()
      const events: NodeJS.EventEmitter = child
      events.once('close', () => {
        if (pages.get(this.key.id) === this) send(this.owner, 'childClosed', this.key.id)
      })
    }
    guest.once('destroyed', () => {
      clearTimeout(this.claimTimer)
      this.releaseLayer()
      if (pages.delete(this.key.id) && !this.owner.window.isDestroyed())
        this.owner.window.contentView.removeChildView(this.clip)
    })
    this.install()
    this.attach(owner)
  }
  releaseLayer() {
    this.underlay = false
    this.stopStream()
  }
  stopStream() {
    const frame = this.layer
    this.layer = undefined
    if (!frame) return
    layers.delete(frame)
    const win = this.owner.window
    if (frame.isDestroyed() || frame.detached || win.isDestroyed() || win.webContents.isDestroyed())
      return
    const root = win.webContents.mainFrame
    if (frame.url !== 'about:blank' || frame.parent !== root || frame.origin !== root.origin) return
    // Revoke at the source as well as in the UI. A late grant must
    // stop its tracks even if the outgoing host has not unmounted yet.
    void frame
      .executeJavaScript('window.layerClosed=true; window.feed?.getTracks().forEach(t=>t.stop())')
      .catch(() => {})
  }
  attach(ctx: WindowContext) {
    this.releaseLayer()
    this.clearHighlight?.()
    this.owner = ctx
    this.key = { id: this.guest.id, token: crypto.randomUUID() }
    this.last = undefined
    this.mounted = false
    this.underlay = false
    moveGuest(this.guest, ctx)
    this.clip.setVisible(false)
    ctx.window.contentView.addChildView(this.clip)
    track(ctx.window)
  }
  state(): PageState {
    const g = this.guest
    return {
      url: g.getURL(),
      title: g.getTitle(),
      back: g.navigationHistory.canGoBack(),
      forward: g.navigationHistory.canGoForward(),
      muted: g.isAudioMuted(),
      loading: g.isLoadingMainFrame(),
      ready: this.ready,
      zoom: g.getZoomFactor(),
    }
  }
  notify(name: string, data: PageUpdate['data'] = {}, withState = true) {
    if (!this.mounted || this.guest.isDestroyed()) return
    send(this.owner, 'nativePage', {
      ...this.key,
      name,
      data,
      state: withState ? this.state() : undefined,
    })
  }
  install() {
    const g = this.guest
    this.clearHighlight = watchFocusHighlight(
      g,
      () => this.owner,
      () => this.last,
    )
    g.on('did-start-navigation', (e) => {
      // A provisional request may be canceled by the current document.
      // Keep that document ready until a replacement actually commits.
      if (e.isMainFrame && !e.isSameDocument) this.failure = undefined
      this.notify('did-start-navigation', {
        isMainFrame: e.isMainFrame,
        url: e.url,
        isInPlace: e.isSameDocument,
      })
    })
    g.on('did-redirect-navigation', (e) => {
      // Only the hop count matters to History. Leave the address in Chromium.
      if (e.isMainFrame && !e.isSameDocument)
        this.notify('did-redirect-navigation', { isMainFrame: true }, false)
    })
    g.on('did-navigate', (_, url, httpResponseCode) => {
      this.httpResponseCode = httpResponseCode
      this.documentVersion++
      this.ready = false
      this.info.clear()
      this.style = undefined
      this.script = ''
      this.notify('did-navigate', { url, httpResponseCode, isMainFrame: true })
    })
    g.on('did-frame-navigate', (_, _url, _code, _status, isMainFrame) => {
      // A child can append to the tab's joint history without changing
      // the main document. Only forward the new tab state.
      if (!isMainFrame) this.notify('did-frame-navigate', { isMainFrame })
    })
    g.on('did-navigate-in-page', (_, url, isMainFrame) =>
      this.notify('did-navigate-in-page', { url, isMainFrame }),
    )
    g.on('dom-ready', () => {
      this.ready = true
      this.notify('dom-ready')
    })
    g.on('did-finish-load', () => this.notify('did-finish-load'))
    g.on('did-stop-loading', () => this.notify('did-stop-loading'))
    g.on('did-fail-load', (_, errorCode, errorDescription, validatedURL, isMainFrame) => {
      const failure = { errorCode, errorDescription, validatedURL, isMainFrame }
      if (isMainFrame && errorCode !== -3) this.failure = { name: 'did-fail-load', data: failure }
      this.notify('did-fail-load', failure)
    })
    g.on('render-process-gone', (_, details) => {
      this.ready = false
      this.documentVersion++
      this.info.clear()
      // The WebContents and its Back stack still belong to this tab.
      // Carry the failure across a window move just like a network error.
      this.failure = { name: 'render-process-gone', data: { details } }
      this.notify(this.failure.name, this.failure.data)
    })
    g.on('page-title-updated', (_, title) => this.notify('page-title-updated', { title }))
    g.on('page-favicon-updated', (_, favicons) => this.notify('page-favicon-updated', { favicons }))
    g.on('enter-html-full-screen', () => this.notify('enter-html-full-screen'))
    g.on('leave-html-full-screen', () => this.notify('leave-html-full-screen'))
    g.on('update-target-url', (_, url) => this.notify('update-target-url', { url }, false))
    g.on('found-in-page', (_, result) => this.notify('found-in-page', { result }, false))
    g.on('before-mouse-event', (e, event) => {
      if (
        !e.defaultPrevented &&
        event.type === 'mouseDown' &&
        this.last?.visible &&
        !this.owner.shieldPages
      )
        this.notify('focus', {}, false)
    })
    // This can arrive after a focus request has already returned. Keep it
    // separate from the mouse-down signal that selects a pane in split view.
    g.on('focus', () => this.notify('native-focus', {}, false))
    g.on('blur', () => this.notify('blur', {}, false))
    g.ipc.on('arc:page-message', (event, channel: string, value: unknown) => {
      if (event.senderFrame !== g.mainFrame || typeof channel !== 'string') return
      if (
        ['page-color', 'canvas-ink', 'first-paint', 'media', 'language', 'highlight'].includes(channel)
      )
        this.info.set(channel, value)
      this.notify('ipc-message', { channel, args: [value] }, false)
    })
  }
  mount() {
    if (this.mounted) return
    clearTimeout(this.claimTimer)
    this.mounted = true
    if (this.begin) {
      const load = this.begin
      this.begin = undefined
      load()
    } else {
      const g = this.guest
      // A failed navigation has a browser entry, but no successful visit.
      // Replaying did-navigate would replace the last good title on handoff.
      if (!this.failure)
        this.notify('did-navigate', {
          url: g.getURL(),
          httpResponseCode: this.httpResponseCode,
          isMainFrame: true,
        })
      if (this.ready) this.notify('dom-ready')
      for (const [channel, value] of this.info)
        this.notify('ipc-message', { channel, args: [value] }, false)
      // An early failure can arrive before the sidebar claims the view.
      if (this.failure) this.notify(this.failure.name, this.failure.data)
      else if (!g.isLoadingMainFrame()) this.notify('did-finish-load')
      this.notify('audio-state-changed', { audible: g.isCurrentlyAudible() })
    }
  }
  move(bounds: PageLocation) {
    const { x, y, width, height, radius, visible, covered, inset } = bounds
    if (
      ![x, y, width, height, radius, inset].every(
        (n) => Number.isFinite(n) && Number.isInteger(n) && Math.abs(n) < 65536,
      ) ||
      width <= 0 ||
      height <= 0 ||
      radius < 0 ||
      inset < 0 ||
      inset > 3
    )
      return
    if (
      bounds.remaining &&
      ![bounds.remaining.left, bounds.remaining.top, bounds.remaining.bottom].every(
        (n) => Number.isInteger(n) && n >= 0 && n < 65536,
      )
    )
      return
    if (!visible || !covered) this.releaseLayer()
    const prior = this.last
    if (
      !visible ||
      bounds.chrome ||
      bounds.blank ||
      !prior ||
      x !== prior.x ||
      y !== prior.y ||
      width !== prior.width ||
      height !== prior.height
    )
      this.clearHighlight?.()
    this.last = bounds
    this.layout()
  }
  layout() {
    const bounds = this.last
    if (!bounds) return
    const { x, y, width, height, radius, visible, chrome, flatTop, inset } = bounds
    const win = this.owner.window
    if (win.isDestroyed() || closingControls(win.webContents)) return
    const root = win.contentView
    const elements = root.children
    const index = elements.indexOf(this.clip)
    const controls = foreground(win)
    const shell = controls ? elements.indexOf(controls) : -1
    const behindControls = index < shell
    // A native child can still hit-test beyond its visible left clip on
    // macOS. While the floating sidebar overlaps a Peek, put both the
    // Peek and its owner behind the shell as soon as the shell has the
    // live layer. No window activation, document freeze or viewport resize.
    // A notice can finish its spring before the live overlay produces
    // its first frame. Show it or the Find field over the actual page
    // until the top strip paints, then restore native hit testing.
    const behind =
      bounds.underneath ||
      (bounds.topOverlay && !this.underlay) ||
      (bounds.sidebarOverPeek && bounds.covered && this.underlay)
    if (visible && index !== -1 && shell !== -1 && !!behind !== behindControls) {
      if (behind) root.addChildView(this.clip, 0)
      else root.addChildView(this.clip)
    }
    if (visible && chrome) focusChild(win, win.webContents)
    if (!visible) {
      if (this.guest.isFocused()) focusChild(win, win.webContents)
      this.clip.setVisible(false)
      return
    }
    // Leave the live widget in the same view hierarchy during a browser
    // overlay. Hiding a focused WebContentsView steals keyboard focus,
    // cancels hover and defers viewport changes even during tab capture.
    const frame = this.view.getBounds()
    // An attached toolbar supplies the upper two corners. Push the
    // top of the mask up behind it instead of rounding the document.
    // An empty SkPath on a composited View can mask *all* descendants.
    // In fullscreen keep its one-point rounding outside the viewport.
    const padding = radius === 0 ? 1 : 0
    const side = inset - padding
    const remaining = this.underlay ? bounds.remaining : undefined
    const left = remaining?.left || side
    const top = remaining?.top || (flatTop ? -Math.max(radius, 1) : side)
    const bottom = remaining?.bottom || side
    const mask = { x: x + left, y: y + top, width: width - side - left, height: height - top - bottom }
    // Native clipping, unlike resizing the web view, never reflows the
    // document. Leave a nonempty widget in place for keyboard focus.
    // A CSS transform moves the card's origin while the native widget
    // still has its unscaled size. Hold the last mask until the scaled
    // frame is ready so it cannot protrude beyond the page's edges.
    const entering = bounds.covered && !bounds.remaining && !this.underlay
    const under =
      bounds.blank ||
      (this.underlay && !remaining) ||
      mask.width < 32 ||
      mask.height < 32 ||
      (entering && (!this.clip.getVisible() || this.clip.getBounds().width <= 1))
    if (!under && !entering) this.clip.setBounds(mask)
    if (!this.clip.getVisible()) this.clip.setVisible(true)
    // Keep the child intersecting the clip. A toolbar normally offsets
    // the widget by its upper radius. Carrying that offset into a 1pt
    // clip would freeze Chromium's viewport during a Zap or a resize.
    const position = { x: under ? 0 : -left, y: under ? 0 : -top, width, height }
    if (
      frame.width !== width ||
      frame.height !== height ||
      frame.x !== position.x ||
      frame.y !== position.y
    )
      this.view.setBounds(position)
    this.clip.setBorderRadius(Math.max(radius, 1))
    if (under) this.clip.setBounds({ x, y, width: 1, height: 1 })
  }
  dispose() {
    this.mounted = false
    this.releaseLayer()
    pages.delete(this.key.id)
    if (!this.guest.isDestroyed()) {
      const win = this.owner.window
      if (!win.isDestroyed()) {
        if (this.guest.isFocused()) focusChild(win, win.webContents)
        win.contentView.removeChildView(this.clip)
      }
      this.guest.close()
    }
  }
}

export function adoptNativeChild(
  ctx: WindowContext,
  child: WebContents,
  prefs: WebPreferences,
  queuedFrom?: WebContents,
) {
  const page = new NativePage(ctx, prefs, child)
  if (queuedFrom) {
    // A window-open child is already alive. Hiding an empty parent
    // doesn't notify Chromium. Give the document its opener's viewport
    // and complete one synchronous show/hide before navigation commits.
    // The mask stays one point across and no frame can reach the screen.
    const source = pages.get(queuedFrom.id)?.view.getBounds() ?? ctx.window.getContentBounds()
    page.clip.setBounds({ x: 0, y: 0, width: 1, height: 1 })
    page.view.setBounds({
      x: 0,
      y: 0,
      width: Math.max(1, source.width),
      height: Math.max(1, source.height),
    })
    page.clip.setVisible(true)
    page.clip.setVisible(false)
  }
  return page.key
}

export function nativeView(
  ctx: WindowContext,
  prefs: WebPreferences,
  initialize: (guest: WebContents) => () => void,
) {
  const page = new NativePage(ctx, prefs)
  page.begin = initialize(page.guest)
  return page.key
}
export function prepareNativeMove(guest: WebContents, owner: WindowContext) {
  const page = pages.get(guest.id)
  if (
    !page ||
    guest.isDestroyed() ||
    owner.window.isDestroyed() ||
    page.owner.shared !== owner.shared ||
    page.owner.window.isDestroyed() ||
    page.owner.options.mode === 'incognito' ||
    (owner.options.mode !== 'browser' && owner.options.mode !== 'blank')
  )
    return
  return () => {
    page.owner.window.contentView.removeChildView(page.clip)
    page.attach(owner)
    return page.key
  }
}
// Refresh the renderer's copy of the physical scale after the native
// controller changes it independently (for example, extension zoom).
export function notifyPageZoom(guest: WebContents) {
  pages.get(guest.id)?.notify('zoom-updated')
}
export function moveNativePage(guest: WebContents, owner: WindowContext) {
  return prepareNativeMove(guest, owner)?.()
}
function target(ctx: WindowContext, key: PageKey) {
  const page = pages.get(key.id)
  if (!page || page.owner !== ctx || page.key.token !== key.token || page.guest.isDestroyed()) return
  return page
}
export function nativeFind(ctx: WindowContext, args: PageFind) {
  return target(ctx, args)?.guest.findInPage(args.text, args.options) ?? -1
}
export function allowPinch(guest: WebContents) {
  return guest.setVisualZoomLevelLimits(1, 4)
}
export async function nativePage(ctx: WindowContext, action: PageRequest) {
  const page = target(ctx, action)
  if (!page) return
  const g = page.guest
  switch (action.op) {
    case 'mount':
      page.mount()
      break
    case 'move':
      page.move(action.value)
      break
    case 'underlay':
      return await pageUnderlay(ctx, action)
    case 'still': {
      if (!page.last?.visible) return
      const version = page.documentVersion
      const eligible = () =>
        target(ctx, action) === page && !!page.last?.visible && page.documentVersion === version
      // WebContents and even its main frame can outlive a reload at the
      // same URL. Never carry a still across a document change or a move.
      const image = await paintedFrame(g, eligible, 'transition').catch(() => undefined)
      if (image && eligible()) return 'data:image/jpeg;base64,' + image.toJPEG(94).toString('base64')
      break
    }
    case 'present':
      if (page.last?.covered && page.last.visible) {
        page.underlay = true
        page.layout()
      }
      break
    case 'chrome':
      if (page.last?.visible) focusChild(ctx.window, ctx.window.webContents)
      break
    case 'focus':
      if (page.last?.visible && !ctx.shieldPages) focusChild(ctx.window, g)
      break
    case 'dispose':
      page.dispose()
      break
    case 'load':
      if (webURL(action.value))
        await g.loadURL(action.value).catch((error: NodeJS.ErrnoException) => {
          // The renderer already receives did-fail-load with the details.
          // Don't log the attempted URL or reject a normal user cancellation.
          if (error.code !== 'ERR_ABORTED' && error.errno !== -3 && !g.isDestroyed())
            throw new Error(error.code || 'Page load failed')
        })
      break
    case 'reload':
      await reloadPage(ctx, g, false)
      break
    case 'stop':
      g.stop()
      break
    case 'back':
    case 'forward':
      stepPageHistory(g, action.op)
      break
    case 'historyButton':
      if (
        page.last?.visible &&
        canFocusChild(ctx.window) &&
        !ctx.shieldPages &&
        ctx.commandBarShield === undefined &&
        !sheetActive(ctx)
      )
        stepPageHistory(g, action.value)
      break
    case 'zoom':
      g.setZoomFactor(action.value)
      // A load or title event can already be on its way with the old
      // factor, overwriting the renderer's optimistic value. Send the
      // applied zoom after it so future page coordinates agree with Chromium.
      page.notify('zoom-updated')
      break
    case 'resetPinch':
      // Clamp the visual viewport of this view only. Page zoom and its
      // host preference are independent and may already be at default.
      try {
        await g.setVisualZoomLevelLimits(1, 1)
      } finally {
        if (!g.isDestroyed()) await allowPinch(g)
      }
      break
    case 'stopFind':
      g.stopFindInPage(action.value)
      break
    // Site customizations belong to a document. A window handoff replays
    // DOM readiness for the new controls, but keeps the existing page.
    case 'boostStyle': {
      if (!page.ready || g.mainFrame.origin !== action.origin || page.style?.text === action.value)
        return
      const old = page.style?.key
      const style: { text: string; key?: string } = { text: action.value }
      page.style = style
      if (old) void g.removeInsertedCSS(old).catch(() => {})
      if (!style.text) return
      try {
        const key = await g.insertCSS(style.text)
        if (page.style === style) style.key = key
        else if (!g.isDestroyed()) void g.removeInsertedCSS(key).catch(() => {})
      } catch {
        if (page.style === style) page.style = undefined
      }
      return
    }
    case 'boostScript': {
      const frame = g.mainFrame
      if (!page.ready || frame.origin !== action.origin || page.script === action.value) return
      page.script = action.value
      if (page.script) await frame.executeJavaScript(page.script)
      return
    }
    case 'style': {
      const key = await g.insertCSS(action.value)
      if (target(ctx, action)) return key
      if (!g.isDestroyed()) await g.removeInsertedCSS(key).catch(() => {})
      return
    }
    case 'clearStyle':
      await g.removeInsertedCSS(action.value)
      break
    case 'evaluate': {
      const result = await g.executeJavaScript(action.value, action.gesture === true)
      return target(ctx, action) ? result : undefined
    }
    case 'send':
      g.send(action.channel, ...action.value)
      break
    case 'input': {
      // The inspector accepts wheel input and sends it to the underlying
      // document, even while it is protecting embedded links from clicks.
      const scrolling = ctx.shieldPages === 'zap' && action.value.type === 'mouseWheel'
      if (page.last?.visible && canFocusChild(ctx.window) && (!ctx.shieldPages || scrolling))
        g.sendInputEvent(action.value)
      break
    }
  }
  return undefined
}

// A tab stream registered with getMediaSourceId() would request display
// permission in the *site's* session. Keep that permission unconditionally
// denied. Instead use one disposable frame belonging to our browser shell.
// Its request can never consume a site presentation or Cast picker grant.
const layers = new WeakMap<WebFrameMain, () => WebFrameMain | undefined>()
export function takePageLayer(
  frame: WebFrameMain,
  request: Electron.DisplayMediaRequestHandlerHandlerRequest,
) {
  const consume = layers.get(frame)
  layers.delete(frame)
  if (!consume || !request.videoRequested || request.audioRequested || !request.userGesture) return
  return consume()
}
async function pageUnderlay(ctx: WindowContext, action: Extract<PageRequest, { op: 'underlay' }>) {
  const page = target(ctx, action)
  if (!page?.last?.visible || !page.last.covered || !/^page-[0-9a-f-]{36}$/.test(action.frame))
    return false
  const shell = ctx.window.webContents.mainFrame
  const frame = shell.frames.find((child) => child.name === action.frame)
  if (
    !frame ||
    frame.detached ||
    frame.url !== 'about:blank' ||
    frame.origin !== shell.origin ||
    frame.parent !== shell
  )
    return false
  // A retry can replace a video source after the renderer has presented
  // a still. Keep the existing clip until the overlay itself leaves. The
  // renderer sends 'present' once per overlay, not once per stream.
  page.stopStream()
  page.layer = frame
  layers.set(frame, () => {
    if (
      !target(ctx, action) ||
      page.layer !== frame ||
      !page.last?.visible ||
      !page.last.covered ||
      ctx.window.isDestroyed() ||
      frame.isDestroyed() ||
      frame.detached ||
      frame.parent !== shell ||
      frame.url !== 'about:blank'
    )
      return
    for (const wait of [80, 360])
      setTimeout(() => {
        if (
          !frame.isDestroyed() &&
          !frame.detached &&
          target(ctx, action) &&
          page.last?.covered &&
          page.guest.isBeingCaptured()
        )
          page.guest.invalidate()
      }, wait).unref()
    return page.guest.mainFrame
  })
  // A tab stream defaults to the whole display's size. On a composited
  // Mac that can raise the page's device scale while an overlay is open.
  // Request the pixels in the actual pane, independent of site zoom.
  const { width, height } = page.last
  try {
    await frame.executeJavaScript(
      `navigator.mediaDevices.getDisplayMedia({
      video:{
        width:{max:2*Math.ceil(${width}*devicePixelRatio/2)},
        height:{max:2*Math.ceil(${height}*devicePixelRatio/2)},
        frameRate:{max:${action.saver ? 15 : 30}}
      },audio:false
    }).then(stream=>{
      if(window.layerClosed)stream.getTracks().forEach(t=>t.stop())
      else window.feed=stream
    })`,
      true,
    )
    if (page.layer !== frame || !target(ctx, action) || frame.isDestroyed() || frame.detached)
      return false
    return app.getGPUFeatureStatus().gpu_compositing?.endsWith('_software') ? 'software' : true
  } catch {
    return false
  } finally {
    layers.delete(frame)
  }
}
