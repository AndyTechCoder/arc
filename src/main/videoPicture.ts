import {
  BrowserWindow,
  screen,
  systemPreferences,
  type Rectangle,
  type WebContents,
  type Display,
  type Point,
} from 'electron'
import { join } from 'node:path'
import { whenMainCommit, whenDestroyed, fromGuest, send } from './windows'
import { appKit } from './appKit'
import { pictureMenu } from './pictureMenu'
import { webURL } from '../shared/urls'
import { pictureFlight } from '../shared/documentPicture'
import { pictureOrigin, pictureTarget } from '../shared/arcPicture'
import {
  placeVideo,
  restoreVideo,
  videoLaunch,
  resizeVideo,
  zoomVideo,
  pinchVideo,
  throwVideo,
  onScreen,
  validVideoAction,
  type VideoStatus,
  type VideoPanel,
  type PictureInput,
} from '../shared/picture'

type Placement = { screenId: number; area: Rectangle; box: Rectangle }
const savedKey = 'LastVideoPIPPosition'
const xy = ({ x, y }: Point) => Number.isFinite(x) && Number.isFinite(y)
function validBox(box?: Rectangle): box is Rectangle {
  return !!box && xy(box) && box.width > 0 && box.height > 0 && box.width <= 16384 && box.height <= 16384
}
function same(a: Rectangle, b: Rectangle) {
  return a.width === b.width && a.height === b.height && a.x === b.x && a.y === b.y
}
function safeStatus(state: VideoStatus) {
  return (
    !!state &&
    state.width > 0 &&
    state.height > 0 &&
    state.width <= 32768 &&
    state.height <= 32768 &&
    typeof state.token === 'string' &&
    /^[a-f0-9]{32}$/.test(state.token) &&
    typeof state.paused === 'boolean' &&
    [state.presentedWidth, state.rate, state.duration, state.time, state.width, state.height].every(
      Number.isFinite,
    )
  )
}
const videoWindow = appKit?.pictureWindow
let active: FloatingVideo | undefined
const origins = new WeakMap<WebContents, { owner: number; point: Point; until: number }>()

// Only the trusted sidebar can supply an origin. Automatic entry, site
// controls and keyboard shortcuts still use immediate placement.
export function markPlayerOrigin(guest: WebContents, point?: Point) {
  origins.delete(guest)
  const owner = fromGuest(guest)
  if (
    !videoWindow ||
    !owner ||
    !point ||
    !xy(point) ||
    owner.window.isDestroyed() ||
    !owner.store.data.settings.animations ||
    systemPreferences.getAnimationSettings().prefersReducedMotion
  )
    return
  const area = owner.window.getContentBounds()
  if (point.x < 0 || point.y < 0 || point.x >= area.width || point.y >= area.height) return
  const entry = {
    owner: owner.window.id,
    point: { x: area.x + point.x, y: area.y + point.y },
    until: performance.now() + 1500,
  }
  origins.set(guest, entry)
  return () => {
    if (origins.get(guest) === entry) origins.delete(guest)
  }
}

// On macOS, attach the controls to Chromium's original video widget.
// While another app is active a nonactivating child panel handles input.
// The video itself never crosses this interface.
class FloatingVideo {
  private overlay?: BrowserWindow
  private attached = false
  private id = 0
  private frame?: Rectangle
  private poller?: NodeJS.Timeout
  private flight?: NodeJS.Timeout
  private entering = false
  private start?: Rectangle
  private zoomRemainder = 0
  private pinch?: { start: Rectangle; width: number }
  private saveZoom?: NodeJS.Timeout
  private gesture?: { last: number; lifted?: number; velocity: Point; position: Point }
  private handled = false
  private display?: Display
  private readonly started = performance.now()
  constructor(
    readonly guest: WebContents,
    public state: VideoStatus,
  ) {}
  get aspect() {
    return this.state.width / this.state.height
  }
  private showState() {
    const wc = this.overlay?.webContents
    if (!this.attached || !wc || wc.isDestroyed() || this.guest.isDestroyed()) return
    const { paused, time, rate, duration } = this.state
    const site = webURL(this.guest.getURL())?.host ?? ''
    // The native overlay owns its security label. Do not put a second
    // host or our Back to Tab hit target over that row.
    wc.send('arc:picture-state', {
      site,
      chromiumOrigin: true,
      paused,
      time,
      rate,
      duration,
    } satisfies VideoPanel)
  }
  update(next: VideoStatus) {
    const prior = this.aspect
    this.state = next
    const frame = this.frame
    if (frame && Math.abs(this.aspect - prior) > 0.001) {
      // The first decoded frame may change the aspect. Do not let an old
      // animation put the video back at its provisional size.
      this.pinch = undefined
      const entering = !this.attached || this.entering
      this.stopMotion()
      const next = entering
        ? this.restore()
        : restoreVideo(this.screen(), this.aspect, frame, this.screen().workArea)
      if (next) this.place(next, entering)
    }
    this.showState()
  }
  private screen() {
    return this.display ?? screen.getPrimaryDisplay()
  }
  private remember() {
    const ctx = fromGuest(this.guest)
    if (!this.frame || !ctx || ctx.options.mode !== 'browser' || !this.handled) return
    const display = this.screen()
    try {
      ctx.library.put(savedKey, {
        screenId: display.id,
        area: display.workArea,
        box: this.frame,
      } satisfies Placement)
    } catch {
      /* The main window may have already closed its database. */
    }
  }
  private restore() {
    const ctx = fromGuest(this.guest)
    if (!ctx || ctx.window.isDestroyed()) return
    const previous =
      ctx.options.mode === 'browser'
        ? ctx.library.get<Placement | undefined>(savedKey, undefined)
        : undefined
    const base = screen.getDisplayMatching(ctx.window.getBounds())
    if (previous && validBox(previous.box) && validBox(previous.area)) {
      this.display = screen.getAllDisplays().find((d) => d.id === previous.screenId) ?? base
      return restoreVideo(this.display, this.aspect, previous.box, previous.area)
    }
    const imported = ctx.options.mode === 'browser' ? ctx.store.data.settings.videoPosition : undefined
    const location = pictureTarget(
      imported,
      screen.getPrimaryDisplay().bounds.height,
      screen.getAllDisplays(),
      base,
    )
    this.display = location.display
    const frame = placeVideo(
      this.display,
      this.aspect,
      location.width ?? (this.state.presentedWidth || this.frame?.width || 224),
    )
    return onScreen(pictureOrigin(frame, this.display.workArea, location), this.display)
  }
  private place(frame: Rectangle, entering = false) {
    if ((!this.attached && !entering) || !validBox(frame)) return
    const actual = videoWindow?.(
      this.attached ? 2 : 4,
      this.id,
      frame.x,
      frame.y,
      frame.width,
      frame.height,
    )
    if (!actual) return this.dispose()
    const [, x, y, width, height] = actual
    this.frame = { x, y, width, height }
  }
  private stopMotion() {
    clearInterval(this.flight)
    this.flight = undefined
    this.entering = false
  }
  private enter() {
    const entry = origins.get(this.guest)
    origins.delete(this.guest)
    const target = this.restore()
    if (!target) return
    const start =
      entry && entry.until >= performance.now() && fromGuest(this.guest)?.window.id === entry.owner
        ? videoLaunch(this.screen(), target, entry.point)
        : undefined
    // Automatic entry and Reduce Motion go straight to the saved corner.
    // The transparent controls need their own renderer, which can take
    // several frames to start. Chromium's native video is already visible.
    if (!start) return this.place(target, true)
    // Move the existing video at its final size. Attaching the controls
    // halfway through must not restart the flight or save its early frames.
    this.entering = true
    this.place(start, true)
    if (active !== this) return
    const advance = pictureFlight(start, target, performance.now())
    this.flight = setInterval(() => {
      const next = advance(performance.now())
      if (!this.frame || !same(next, this.frame)) this.place(next, true)
      if (same(next, target)) this.stopMotion()
    }, 10)
    this.flight.unref()
  }
  private check = () => {
    if (this.guest.isDestroyed() || !fromGuest(this.guest)) return this.dispose()
    const frame = videoWindow?.(0, this.id)
    if (!frame) {
      if (this.id || performance.now() - this.started > 2500) this.dispose()
      return
    }
    const [id, x, y, width, height] = frame
    if (!this.id) {
      this.id = id
      this.frame = { x, y, width, height }
      this.enter()
      if (active === this) this.create()
    } else if (this.frame && !this.start && !this.gesture && !this.flight) {
      const visible = { x, y, width, height }
      if (!same(this.frame, visible)) {
        // Chromium can resize the overlay again on the first decoded frame,
        // including while the controller is still loading.
        this.place(this.frame, !this.attached)
      }
    }
  }
  begin() {
    this.poller = setInterval(this.check, 60)
    this.poller.unref()
    this.check()
  }
  private adjust = () => {
    if (!this.frame || !this.attached) return
    this.stopMotion()
    this.pinch = undefined
    const current = this.screen()
    const next = screen.getAllDisplays().find((d) => d.id === current.id)
    const owner = fromGuest(this.guest)?.window
    this.display =
      next ??
      (owner && !owner.isDestroyed()
        ? screen.getDisplayMatching(owner.getBounds())
        : screen.getPrimaryDisplay())
    this.place(restoreVideo(this.display, this.aspect, this.frame, current.workArea))
  }
  private create() {
    const window = new BrowserWindow({
      ...this.frame,
      title: 'Picture in Picture',
      frame: false,
      transparent: true,
      hasShadow: false,
      show: false,
      roundedCorners: false,
      resizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      acceptFirstMouse: true,
      minimizable: false,
      maximizable: false,
      movable: false,
      backgroundColor: '#00000000',
      type: 'panel',
      webPreferences: {
        nodeIntegration: false,
        sandbox: true,
        contextIsolation: true,
        webviewTag: false,
        // On macOS the controls can live in the video widget while
        // their backing BrowserWindow is ordered out.
        backgroundThrottling: false,
        partition: 'arc-picture-controls',
        preload: join(__dirname, 'picture.cjs'),
      },
    })
    this.overlay = window
    window.setMenu(null)
    pictureMenu(
      this.guest,
      window,
      (onTop) => this.attached && active === this && !!videoWindow?.(onTop ? 5 : 6, this.id),
    )
    const wc = window.webContents
    wc.session.setPermissionRequestHandler((_wc, _permission, done) => done(false))
    wc.session.setPermissionCheckHandler(() => false)
    wc.setWindowOpenHandler(() => ({ action: 'deny' }))
    wc.on('will-navigate', (event) => event.preventDefault())
    wc.ipc.on('arc:picture-input', (event, input: PictureInput) => {
      if (this.attached && event.senderFrame === wc.mainFrame && active === this) this.input(input)
    })
    window.on('closed', () => this.dispose())
    window.once('ready-to-show', () => {
      if (active !== this || window.isDestroyed() || this.guest.isDestroyed()) return
      if (!videoWindow?.(1, this.id, window.getNativeWindowHandle())) return this.dispose()
      this.attached = true
      const frame = this.flight ? this.frame : this.restore()
      if (!frame) return this.dispose()
      this.place(frame)
      if (!this.attached || window.isDestroyed()) return
      screen.on('display-metrics-changed', this.adjust)
      screen.on('display-removed', this.adjust)
      window.showInactive()
      // Wait until the panel has presented its views. Prevent the backing
      // window from taking focus when it handles clicks in another app.
      if (videoWindow?.(7, this.id)) window.setFocusable(false)
      this.showState()
      clearInterval(this.poller)
      this.poller = setInterval(this.check, 500)
      this.poller.unref()
    })
    void wc.loadFile(join(__dirname, 'picture.html')).catch(() => this.dispose())
  }
  dispose() {
    if (active !== this) return
    active = undefined
    this.stopMotion()
    clearInterval(this.poller)
    if (this.saveZoom) {
      clearTimeout(this.saveZoom)
      this.remember()
    }
    screen.off('display-removed', this.adjust)
    screen.off('display-metrics-changed', this.adjust)
    // The video entry starts before the controls finish loading.
    if (this.id) videoWindow?.(3, this.id)
    this.attached = false
    if (this.overlay && !this.overlay.isDestroyed()) this.overlay.destroy()
  }
  private input(input: PictureInput) {
    if (this.guest.isDestroyed() || !this.frame) return
    if (validVideoAction(input)) {
      if (input === 'back') {
        const ctx = fromGuest(this.guest)
        if (ctx && !ctx.window.isDestroyed()) {
          ctx.window.show()
          ctx.window.focus()
          send(ctx, 'selectGuest', this.guest.id)
        }
      }
      if (!this.guest.isDestroyed()) this.guest.send('arc:video-control', this.state.token, input)
      return
    }
    if (!input || typeof input !== 'object') return
    if (input.gesture === 'zoom') {
      if (
        this.start ||
        !input.anchor ||
        !xy(input.anchor) ||
        !Number.isFinite(input.pixels) ||
        !input.pixels
      )
        return
      this.stopMotion()
      this.gesture = undefined
      this.pinch = undefined
      const { frame, remainder } = zoomVideo(
        this.screen(),
        this.aspect,
        this.frame,
        input.anchor,
        input.pixels,
        this.zoomRemainder,
      )
      this.zoomRemainder = remainder
      this.applyZoom(frame)
      return
    }
    if (!input.delta || !xy(input.delta)) return
    this.stopMotion()
    this.gesture = undefined
    this.zoomRemainder = 0
    this.pinch = undefined
    const box = (this.start ??= this.frame)
    if (input.gesture === 'resize' && typeof input.edge === 'string') {
      const frame = resizeVideo(this.screen(), this.aspect, box, input.edge, input.delta)
      if (!same(frame, this.frame)) this.place(frame)
    } else if (input.gesture === 'move') {
      const proposed = { ...box, x: box.x + input.delta.x, y: box.y + input.delta.y }
      const display = screen.getDisplayMatching(proposed)
      this.display = display
      const frame = placeVideo(display, this.aspect, box.width, proposed)
      if (!same(frame, this.frame)) this.place(frame)
    }
    if (input.final) {
      this.handled = true
      this.start = undefined
      this.remember()
    }
  }
  private applyZoom(frame: Rectangle) {
    if (!this.frame) return
    if (!same(frame, this.frame)) this.place(frame)
    if (!this.attached) return
    this.handled = true
    clearTimeout(this.saveZoom)
    this.saveZoom = setTimeout(() => {
      this.saveZoom = undefined
      this.zoomRemainder = 0
      this.pinch = undefined
      this.remember()
    }, 200)
    this.saveZoom.unref()
  }
  scroll(owner: number, phase: number, x: number, y: number, time: number, amount: number) {
    if (
      owner !== this.id ||
      !this.attached ||
      !this.frame ||
      this.start ||
      ![x, y, time, amount].every(Number.isFinite)
    )
      return
    if (phase >= 17) {
      // A trackpad can send a scroll begin before identifying a pinch.
      // Discard that drag, including any late momentum from the lift.
      this.stopMotion()
      this.gesture = undefined
      this.zoomRemainder = 0
      if (phase === 17 || !this.pinch) this.pinch = { start: this.frame, width: this.frame.width }
      const { start, width } = this.pinch
      const next = pinchVideo(this.screen(), this.aspect, start, width, amount)
      this.pinch.width = next.frame.width + next.remainder
      if (phase === 19) this.pinch = undefined
      this.applyZoom(next.frame)
      return
    }
    // A missing magnify-end event expires with the zoom save timer.
    if (this.pinch) return
    if (phase === 6) {
      this.stopMotion()
      this.gesture = {
        last: time - 16,
        velocity: { x: 0, y: 0 },
        position: { x: this.frame.x, y: this.frame.y },
      }
    }
    const g = this.gesture
    if (!g) return
    if (phase === 6 || phase === 7) {
      const dt = Math.max(4, time - g.last)
      g.velocity = { x: g.velocity.x * 0.42 + (x * 580) / dt, y: g.velocity.y * 0.42 + (y * 580) / dt }
      g.last = time
      const target = { ...this.frame, x: g.position.x + x, y: g.position.y + y }
      const display = screen.getDisplayMatching(target)
      this.display = display
      const next = onScreen(target, display)
      g.position = {
        x: next.x === Math.round(target.x) ? target.x : next.x,
        y: next.y === Math.round(target.y) ? target.y : next.y,
      }
      this.place(next)
    } else if (phase === 8 || phase === 10) {
      g.lifted = time
      this.handled = true
      this.remember()
      if (phase === 10) this.gesture = undefined
      else
        setTimeout(() => {
          if (this.gesture === g) this.gesture = undefined
        }, 180).unref()
    } else if (phase === 9 && g.lifted !== undefined && time - g.lifted < 110) {
      this.gesture = undefined
      const start = this.frame
      const goal = throwVideo(this.screen(), start, g.velocity)
      const since = performance.now()
      this.flight = setInterval(() => {
        const t = (performance.now() - since) / 1000
        if (t > 0.4) {
          this.stopMotion()
          this.place(goal)
          this.remember()
          return
        }
        const step = (key: 'x' | 'y') => {
          const diff = start[key] - goal[key]
          return goal[key] + (diff + (diff * 24 + g.velocity[key]) * t) * Math.exp(-24 * t)
        }
        this.place(onScreen({ ...start, x: step('x'), y: step('y') }, this.screen()))
      }, 10)
    }
  }
}

export function hasFloatingVideo() {
  return !!active
}

export function videoScroll(owner: number, phase: number, x = 0, y = 0, time = 0, amount = 0) {
  active?.scroll(owner, phase, x, y, time, amount)
}
export function watchVideoPicture(guest: WebContents) {
  if (!videoWindow) return
  const clear = () => {
    origins.delete(guest)
    if (active?.guest === guest) active.dispose()
  }
  let lastToken: string | undefined
  guest.ipc.on('arc:video-picture', (event, state: VideoStatus) => {
    if (
      guest.isDestroyed() ||
      event.senderFrame !== guest.mainFrame ||
      !safeStatus(state) ||
      !fromGuest(guest)
    )
      return
    if (lastToken === state.token) {
      if (active?.guest === guest && active.state.token === state.token) active.update(state)
      return
    }
    lastToken = state.token
    active?.dispose()
    active = new FloatingVideo(guest, state)
    active.begin()
  })
  guest.ipc.on('arc:video-picture-ended', (event, token) => {
    if (!guest.isDestroyed() && event.senderFrame === guest.mainFrame && active?.state.token === token)
      clear()
  })
  whenMainCommit(guest, clear)
  whenDestroyed(guest, clear)
}
