import { get, subscribe } from '../store'
import { savingPower } from '../../shared/battery'
import { softwarePage } from './softwarePage'
import type { PageKey, PageRequest, PageLocation } from '../../shared/nativePage'

type WithoutKey<T> = T extends PageKey ? Omit<T, keyof PageKey> : never
export type PageCommand = WithoutKey<PageRequest>
type Send = (query: PageCommand) => Promise<unknown>

// For a resting Peek the native page covers the whole card. Give its
// replacement a chance to paint before starting the return spring. A
// stalled tab or background window must never prevent dismissal.
const preparing = new WeakMap<HTMLElement, () => void>()
export function preparePeekClose(view: HTMLElement) {
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      if (preparing.get(view) === finish) preparing.delete(view)
      resolve()
    }
    const timer = setTimeout(finish, 100)
    preparing.set(view, finish)
  })
}

// Most overlays draw directly above the native page. A moving card or
// a partially covered page that needs native hit testing has to be clipped
// by the shell instead. For those cases use the same tab's video-only
// surface in its DOM slot. Never capture a display or the host window.
export function pageLayer(view: Electron.WebviewTag, send: Send) {
  let current: AbortController | undefined
  let region: PageLocation | undefined
  let painted = false
  let stopped = false
  function present(signal: AbortSignal) {
    if (signal.aborted || painted) return
    painted = true
    const ready = preparing.get(view)
    if (!ready) return void send({ op: 'present' })
    // A decoded frame and a composited frame can be a paint apart.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!signal.aborted) void send({ op: 'present' })
        ready()
      }),
    )
  }
  // One decoded frame lets a Peek start scaling the source before its
  // live surface delivers video. Discard unused frames after a quick
  // cancellation and release the image as soon as video paints.
  let primed: Promise<HTMLImageElement | undefined> | undefined
  let requested = false
  async function frame() {
    const data = await send({ op: 'still' }).catch(() => undefined)
    if (typeof data !== 'string') return
    const image = new Image()
    image.src = data
    image.draggable = false
    image.className = 'page-layer painted still'
    image.setAttribute('aria-hidden', 'true')
    try {
      await image.decode()
      return image
    } catch {
      return
    }
  }
  function prepare() {
    if (stopped || painted || primed) return
    const started = frame()
    primed = started
    setTimeout(() => {
      if (primed === started) primed = undefined
    }, 400)
  }
  // The immediate transition and the 260 ms backup can race on a
  // busy compositor. Share the capture for this cover only. A different
  // document or an aborted overlay must start with a fresh surface.
  let pending: { signal: AbortSignal; image: ReturnType<typeof frame> } | undefined
  const liveVideo = () => view.querySelector<HTMLVideoElement>('video.page-layer.painted')
  async function fallback(signal: AbortSignal, reason: 'motion' | 'timeout' | 'retry') {
    // Reconnecting can take several seconds. Keep the last good still
    // visible until a fresh one arrives, never cover a recovered stream.
    const obsolete = () => signal.aborted || (reason === 'retry' ? !!liveVideo() : painted)
    if (obsolete() || (reason === 'motion' && requested)) return
    requested = true
    if (pending?.signal !== signal) {
      pending = { signal, image: primed ?? frame() }
      primed = undefined
    }
    const task = pending
    const image = await task.image
    if (pending === task) pending = undefined
    if (obsolete()) return
    if (image) {
      const previous = view.querySelector('.page-layer.still')
      if (previous) previous.replaceWith(image)
      else view.prepend(image)
    } else if (reason === 'motion') return
    present(signal)
  }
  async function stream(signal: AbortSignal, ready: () => void, lost: () => void) {
    const host = document.createElement('iframe')
    host.name = 'page-' + crypto.randomUUID()
    host.allow = "display-capture 'self'"
    host.hidden = true
    host.tabIndex = -1
    host.setAttribute('aria-hidden', 'true')
    view.append(host)
    const discard = () => {
      const child = host.contentWindow as (Window & { layerClosed?: boolean }) | null
      if (child) child.layerClosed = true
      host.remove()
    }
    signal.addEventListener('abort', discard)
    let saver = savingPower(get())
    const granted = await send({ op: 'underlay', frame: host.name, saver })
    if (signal.aborted) return
    const media = (host.contentWindow as (Window & { feed?: MediaStream }) | null)?.feed
    if (!granted || !media || media.getAudioTracks().length || media.getVideoTracks().length !== 1) {
      host.remove()
      throw new Error('No live page surface')
    }
    const end = () => media.getTracks().forEach((track) => track.stop())
    if (signal.aborted) return end()
    const track = media.getVideoTracks()[0]
    // Keep the cap in physical pixels when a split, sidebar or display
    // changes. The video format uses pairs of pixels. Preserve the same
    // track across resizes and battery changes, including while typing.
    const tune = () => {
      if (signal.aborted || !region) return
      const pixels = (v: number) => 2 * Math.ceil((v * devicePixelRatio) / 2)
      const width = pixels(region.width)
      const height = pixels(region.height)
      const constraints = track.getConstraints()
      const next = savingPower(get())
      if (
        saver === next &&
        (constraints.width as ConstrainULongRange)?.max === width &&
        (constraints.height as ConstrainULongRange)?.max === height
      )
        return
      saver = next
      void track
        .applyConstraints({
          width: { max: width },
          height: { max: height },
          frameRate: { max: saver ? 15 : 30 },
        })
        .catch(() => {})
    }
    // Only this video-only overlay surface is ours. Never constrain
    // camera, Cast or presentation streams owned by a website.
    const unwatch = subscribe(() => {
      if (savingPower(get()) !== saver) tune()
    })
    let timer: number | undefined
    const resize = () => {
      clearTimeout(timer)
      timer = window.setTimeout(tune, 80)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(view)
    window.addEventListener('resize', resize, { signal })
    tune()
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.disablePictureInPicture = true
    video.disableRemotePlayback = true
    video.className = 'page-layer'
    video.setAttribute('aria-hidden', 'true')
    video.srcObject = media
    signal.removeEventListener('abort', discard)
    signal.addEventListener('abort', () => {
      unwatch()
      observer.disconnect()
      clearTimeout(timer)
      end()
      video.srcObject = null
      video.remove()
      discard()
    })
    track.addEventListener('ended', lost, { once: true, signal })
    video.addEventListener('error', lost, { once: true, signal })
    view.append(video)
    video.requestVideoFrameCallback(() => {
      if (signal.aborted) return
      ready()
      video.classList.add('painted')
      if (granted === 'software') softwarePage(video, signal, () => region)
      view.querySelector('.page-layer.still')?.remove()
      present(signal)
      // A freshly navigated Peek can deliver one frame from before the
      // page finished painting, then stay live without producing another.
      // A normal second frame cancels this one-shot check.
      if (view.closest('.page-frame.peek[data-peek-motion]')) watchFrame(signal, 'peek')
      // A Zap selection can predate the first frame or a reconnection.
      // Re-arm against the new video, which may have queued an older view.
      else if (get().editingZap && view.closest('.page-frame')?.querySelector('.zap-veil'))
        watchFrame(signal, 'zap')
    })
    await video.play()
  }
  // A temporary compositor frame can disappear during a focus change or
  // end before the video element presents its first frame. Keep the still
  // until its replacement paints and limit retries to this one overlay.
  function connect(signal: AbortSignal, attempt = 0) {
    if (signal.aborted) return
    const controller = new AbortController()
    const active = AbortSignal.any([signal, controller.signal])
    const timeout = setTimeout(recover, 1800)
    active.addEventListener('abort', () => clearTimeout(timeout), { once: true })
    function recover() {
      if (active.aborted) return
      controller.abort()
      void fallback(signal, 'retry')
      if (attempt >= 2) return
      const retry = setTimeout(() => connect(signal, attempt + 1), attempt ? 360 : 80)
      signal.addEventListener('abort', () => clearTimeout(retry), { once: true })
    }
    void stream(active, () => clearTimeout(timeout), recover).catch(recover)
  }
  // A tab may stop delivering frames without ending its video track.
  // Zap's selected boxes can otherwise move while the page underneath
  // stays frozen. After the last layout change wait for a live frame. If
  // it never comes, show just that tab's current pixels until it resumes.
  let cancelRefresh: (() => void) | undefined
  function layout(event: Electron.IpcMessageEvent) {
    if (event.channel !== 'zap-result' || !current || !get().editingZap) return
    // A transform between clicks needn't raise a resize or scroll event.
    // Check the fresh hit test and changes of group, never pointer hover.
    const result = event.args[0]
    if (
      result?.type === 'layout' ||
      result?.type === 'scroll' ||
      result?.type === 'preview' ||
      (result?.type === 'select' && result.pick)
    )
      watchFrame(current.signal, 'zap')
  }
  function watchFrame(signal: AbortSignal, reason: 'peek' | 'zap') {
    cancelRefresh?.()
    const video = liveVideo()
    const timer = window.setTimeout(
      async () => {
        if (!painted || liveVideo() !== video || cancelRefresh !== cancel) return
        if (reason === 'peek' && !view.closest('.page-frame.peek[data-peek-motion]')) return cancel()
        if (reason === 'zap' && !get().editingZap) return cancel()
        const next = await frame()
        if (!next || cancelRefresh !== cancel || liveVideo() !== video) return
        view.querySelector('.page-layer.still')?.remove()
        view.append(next)
      },
      reason === 'peek' ? 260 : 180,
    )
    // A queued frame can reach the shell after its page has already
    // moved. Only retire the backup for a frame captured after layout.
    // Where Chromium reports only presentation time, allow one capture
    // interval for an in-flight frame to reach the compositor.
    const changed = performance.now()
    const interval = 1000 / (savingPower(get()) ? 15 : 30)
    let handle = video?.requestVideoFrameCallback(resume)
    function resume(_: number, frame: VideoFrameCallbackMetadata) {
      if (cancelRefresh !== cancel || video !== liveVideo()) return
      if ((frame.captureTime ?? frame.presentationTime - interval) <= changed) {
        handle = video?.requestVideoFrameCallback(resume)
        return
      }
      cancel()
      view.querySelector('.page-layer.still')?.remove()
    }
    function cancel() {
      clearTimeout(timer)
      if (handle !== undefined) video?.cancelVideoFrameCallback(handle)
      signal.removeEventListener('abort', cancel)
      cancelRefresh = undefined
    }
    signal.addEventListener('abort', cancel, { once: true })
    cancelRefresh = cancel
  }
  view.addEventListener('ipc-message', layout)
  function cover(bounds?: PageLocation, motion = false) {
    if (stopped) return
    region = bounds
    const value = !!bounds?.covered
    if (value === !!current) {
      if (motion && current) void fallback(current.signal, 'motion')
      return
    }
    requested = false
    pending = undefined
    cancelRefresh?.()
    current?.abort()
    view.querySelector('.page-layer.still')?.remove()
    painted = false
    current = undefined
    if (!value) return
    current = new AbortController()
    const { signal } = current
    const timer = setTimeout(() => void fallback(signal, 'timeout'), 260)
    signal.addEventListener('abort', () => clearTimeout(timer))
    connect(signal)
    if (motion) void fallback(signal, 'motion')
  }
  function release() {
    cover()
    primed = undefined
    stopped = true
    view.removeEventListener('ipc-message', layout)
    listeners.abort()
  }
  // The covering element receives only events that actually hit the
  // page. Browser controls retain normal DOM hit testing and page shields
  // still apply in the main process.
  function relay(e: MouseEvent | WheelEvent) {
    if (!e.isTrusted || e.defaultPrevented || !view.closest('.page-frame.visible')) return
    const r = view.getBoundingClientRect()
    if (!r.width || !r.height) return
    const modifiers: NonNullable<Electron.MouseInputEvent['modifiers']> = []
    if (e.metaKey) modifiers.push('meta')
    if (e.ctrlKey) modifiers.push('control')
    if (e.altKey) modifiers.push('alt')
    if (e.shiftKey) modifiers.push('shift')
    if (e.buttons & 1) modifiers.push('leftbuttondown')
    if (e.buttons & 2) modifiers.push('rightbuttondown')
    if (e.buttons & 4) modifiers.push('middlebuttondown')
    const base = {
      x: Math.round(((e.clientX - r.x) * view.clientWidth) / r.width),
      globalX: Math.round(e.screenX),
      globalY: Math.round(e.screenY),
      y: Math.round(((e.clientY - r.y) * view.clientHeight) / r.height),
      modifiers,
    }
    if (e.type === 'contextmenu') {
      e.preventDefault()
      return
    }
    if (e instanceof WheelEvent) {
      e.preventDefault()
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? r.height : 1
      void send({
        op: 'input',
        value: {
          ...base,
          type: 'mouseWheel',
          canScroll: true,
          hasPreciseScrollingDeltas: true,
          deltaX: -e.deltaX * unit,
          deltaY: -e.deltaY * unit,
        },
      })
      return
    }
    const type =
      e.type === 'mousedown'
        ? 'mouseDown'
        : e.type === 'mouseup'
          ? 'mouseUp'
          : e.type === 'mouseleave'
            ? 'mouseLeave'
            : 'mouseMove'
    // Electron's sendInputEvent only understands the first three
    // buttons. Do not turn a history press over a covered link into
    // a left click. Like Chromium, act once, on release, in this pane.
    if (e.button > 2) {
      e.preventDefault()
      if (e.button !== 3 && e.button !== 4) return
      if (type === 'mouseDown') void send({ op: 'focus' })
      if (type === 'mouseUp')
        void send({ op: 'historyButton', value: e.button === 3 ? 'back' : 'forward' })
      return
    }
    const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left'
    if (type === 'mouseDown') {
      e.preventDefault()
      void send({ op: 'focus' })
    }
    void send({
      op: 'input',
      value: {
        ...base,
        type,
        button,
        clickCount: e.detail,
        movementX: e.movementX,
        movementY: e.movementY,
      },
    })
  }
  const listeners = new AbortController()
  const target: HTMLElement = view
  for (const type of [
    'wheel',
    'mousedown',
    'mouseup',
    'mousemove',
    'mouseleave',
    'contextmenu',
  ] as const)
    target.addEventListener(type, relay, { signal: listeners.signal, passive: false })
  return { cover, release, prepare }
}
