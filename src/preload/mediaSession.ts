import { contextBridge } from 'electron'
import type { MediaStatus } from '../shared/bridge'

type DisplayTrack = {
  kind: 'audio' | 'video'
  settings: MediaTrackSettings
  readable: ReadableStream<import('../shared/display').DisplaySample>
}
declare const MediaStreamTrackGenerator: {
  new (options: {
    kind: 'audio' | 'video'
  }): MediaStreamTrack & { writable: WritableStream<AudioData | VideoFrame> }
}

// The page owns its Media Session callbacks. Electron doesn't expose them
// on WebContents. Observe registration in the page's world while leaving
// the original browser API, return values and permission flow in place.
// Callbacks and media elements stay in this document. No privileged
// functions are passed to the site.
function sessionControls() {
  const session = navigator.mediaSession
  type Handlers = Map<string, MediaSessionActionHandler>
  const callbacks: Handlers = new Map()
  const embeddedControls = new WeakMap<Document, Handlers>()
  const playback = ['play', 'pause', 'nexttrack', 'previoustrack']
  // Sites often host their controls on the parent and put a bare player
  // inside a frame. A frame declaring transport handlers owns its playlist
  // as a unit. Don't send a missing Next action to an unrelated session.
  function transport(item?: HTMLMediaElement | null) {
    const local = item && embeddedControls.get(item.ownerDocument)
    return local && playback.some((key) => local.has(key)) ? local : callbacks
  }
  const capture = new Set<WeakRef<MediaStreamTrack>>()
  type FrameLifetime = { closed: boolean }
  const embedded = new WeakMap<MediaStreamTrack, FrameLifetime>()
  const display = new Set<WeakRef<MediaStreamTrack>>()
  let stopSharing = () => {}
  let microphone: boolean | undefined
  let camera: boolean | undefined
  const signal = () => document.dispatchEvent(new Event('arc-session-change'))
  // A new Audio() can play without ever entering the document. Its
  // events won't bubble to our document listeners. Give the isolated
  // listener the native element during play, preserving the original
  // promise, receiver checks and autoplay policy.
  let starting: HTMLAudioElement | undefined
  function observePlayback(doc: Document, view: Window & typeof globalThis) {
    const proto = view.HTMLMediaElement.prototype
    proto.play = new Proxy(proto.play, {
      apply(target, self, args) {
        const result = Reflect.apply(target, self, args)
        try {
          if (self instanceof view.HTMLAudioElement && self.ownerDocument === doc && !self.isConnected) {
            starting = self
            document.dispatchEvent(new Event('arc-audio-start'))
          }
        } catch {
          // A page may override DOM helpers. Never interrupt playback.
        } finally {
          starting = undefined
        }
        return result
      },
    })
  }
  function observeSession(session: MediaSession, actions: Handlers) {
    // A site may install its controls long before it begins playing.
    // These properties have no change event. Preserve Blink's accessor
    // and notify the isolated listener only once a write succeeds.
    const prototype = Object.getPrototypeOf(session)
    for (const key of ['playbackState', 'metadata']) {
      const field = Object.getOwnPropertyDescriptor(prototype, key)
      if (!field?.set || !field.configurable) continue
      Object.defineProperty(prototype, key, {
        ...field,
        set: new Proxy(field.set, {
          apply(target, self, args) {
            const result = Reflect.apply(target, self, args)
            if (self === session) signal()
            return result
          },
        }),
      })
    }
    session.setActionHandler = new Proxy(session.setActionHandler, {
      apply(target, self, args: [MediaSessionAction, MediaSessionActionHandler | null]) {
        const result = Reflect.apply(target, self, args)
        if (self === session) {
          const [action, handler] = args
          if (handler) actions.set(action, handler)
          else actions.delete(action)
          signal()
        }
        return result
      },
    })
  }
  if (session) {
    observeSession(session, callbacks)
    for (const key of ['setCameraActive', 'setMicrophoneActive'] as const) {
      if (!session[key]) continue
      session[key] = new Proxy(session[key], {
        apply(target, self, args: [boolean]) {
          const result = Reflect.apply(target, self, args)
          if (self === session)
            void Promise.resolve(result).then(
              () => {
                if (key === 'setMicrophoneActive') microphone = !!args[0]
                else camera = !!args[0]
                signal()
              },
              () => {},
            )
          return result
        },
      })
    }
  }
  let observeCapture: ((view: Window & typeof globalThis, owner?: FrameLifetime) => void) | undefined
  const devices = navigator.mediaDevices
  // Only track a capture the page started successfully. Do not enumerate
  // devices, open streams, or move media data between worlds.
  if (typeof devices?.getUserMedia === 'function') {
    const known = new WeakMap<MediaStreamTrack, typeof capture>()
    function follow(track: MediaStreamTrack, group: typeof capture, owner?: FrameLifetime) {
      if (known.has(track) || track.readyState === 'ended') return
      known.set(track, group)
      if (owner) embedded.set(track, owner)
      group.add(new WeakRef(track))
      track.addEventListener('ended', signal, { once: true })
    }
    // Some call clients keep a clone alive after stopping the original.
    // Stopping a track directly does not fire its 'ended' event.
    const stop = MediaStreamTrack.prototype.stop
    stopSharing = () => {
      for (const ref of display) {
        const track = ref.deref()
        if (!track || track.readyState === 'ended') continue
        Reflect.apply(stop, track, [])
        // Sites listen for the user ending a presentation in the browser.
        track.dispatchEvent(new Event('ended'))
      }
      signal()
    }
    function cloned(original: MediaStreamTrack, copy: MediaStreamTrack) {
      const group = known.get(original)
      if (group && original.kind === copy.kind) follow(copy, group, embedded.get(original))
    }
    observeCapture = (view, owner) => {
      const input = view.navigator.mediaDevices
      if (typeof input?.getUserMedia !== 'function') return
      const tracks = view.MediaStreamTrack.prototype
      tracks.stop = new Proxy(tracks.stop, {
        apply(target, self, args) {
          const result = Reflect.apply(target, self, args)
          if (known.has(self)) signal()
          return result
        },
      })
      tracks.clone = new Proxy(tracks.clone, {
        apply(target, self, args) {
          const copy = Reflect.apply(target, self, args)
          cloned(self, copy)
          return copy
        },
      })
      const streams = view.MediaStream.prototype
      streams.clone = new Proxy(streams.clone, {
        apply(target, self, args) {
          const copy = Reflect.apply(target, self, args)
          const originals = self.getTracks() as MediaStreamTrack[]
          for (const [i, track] of copy.getTracks().entries()) cloned(originals[i], track)
          return copy
        },
      })
      input.getUserMedia = new Proxy(input.getUserMedia, {
        apply(target, self, args: [MediaStreamConstraints]) {
          const result = Reflect.apply(target, self, args)
          if (self === input)
            void result.then(
              (stream: MediaStream) => {
                for (const track of stream.getTracks()) follow(track, capture, owner)
                signal()
              },
              () => {},
            )
          return result
        },
      })
    }
    // Only the data flows into this document. The browser owns the
    // capture, its source selection and its stop control.
    if (typeof devices.getDisplayMedia === 'function') {
      let pending = false
      let connection: MessagePort | undefined
      const disconnected = () => {
        connection?.close()
        connection = undefined
        stopSharing()
      }
      const denied = () => new DOMException('Permission denied', 'NotAllowedError')
      type Hints = DisplayMediaStreamOptions & {
        selfBrowserSurface?: 'include' | 'exclude'
        monitorTypeSurfaces?: 'include' | 'exclude'
        surfaceSwitching?: 'include' | 'exclude'
        preferCurrentTab?: boolean
      }
      devices.getDisplayMedia = async (options: Hints = {}) => {
        if (options.selfBrowserSurface === 'exclude' && options.preferCurrentTab)
          throw new TypeError('Conflicting browser surface constraints')
        if (
          options.monitorTypeSurfaces === 'exclude' &&
          typeof options.video === 'object' &&
          options.video?.displaySurface === 'monitor'
        )
          throw new TypeError('Conflicting monitor constraints')
        if (options.video === false) throw new TypeError('Display capture needs video')
        if (pending || !navigator.userActivation.isActive)
          throw new DOMException('A user gesture is required', 'InvalidStateError')
        if (typeof MediaStreamTrackGenerator === 'undefined')
          throw new DOMException('Display capture is unavailable', 'NotSupportedError')
        pending = true
        return new Promise<MediaStream>((resolve, reject) => {
          const reset = () => {
            pending = false
            window.removeEventListener('message', receive, true)
            document.removeEventListener('arc-display-denied', cancel)
            clearTimeout(timer)
          }
          const cancel = () => {
            reset()
            reject(denied())
          }
          const receive = (event: MessageEvent) => {
            if (
              event.source !== window ||
              event.origin !== location.origin ||
              event.data !== 'arc:display-source' ||
              !event.ports[0]
            )
              return
            event.stopImmediatePropagation()
            reset()
            const port = event.ports[0]
            connection = port
            port.onmessage = ({ data }: { data: DisplayTrack[] }) => {
              if (port !== connection) return
              try {
                const output = new MediaStream()
                for (const { kind, settings, readable } of data) {
                  const track = new MediaStreamTrackGenerator({ kind })
                  const get = track.getSettings.bind(track)
                  if (kind === 'video')
                    track.getSettings = () => ({
                      ...settings,
                      ...get(),
                      displaySurface: settings.displaySurface,
                    })
                  follow(track, display)
                  output.addTrack(track)
                  void readable
                    .pipeThrough(
                      new TransformStream<
                        import('../shared/display').DisplaySample,
                        AudioData | VideoFrame
                      >({
                        transform(sample, controller) {
                          controller.enqueue(
                            sample.kind === 'video'
                              ? new VideoFrame(sample.data, sample.init)
                              : new AudioData(sample.init),
                          )
                        },
                      }),
                    )
                    .pipeTo(track.writable)
                    .catch(() => {
                      if (port === connection && kind === 'video' && track.readyState === 'live')
                        disconnected()
                    })
                }
                resolve(output)
                signal()
              } catch {
                disconnected()
                reject(denied())
              }
            }
          }
          const timer = setTimeout(cancel, 110000)
          document.addEventListener('arc-display-denied', cancel, { once: true })
          window.addEventListener('message', receive, true)
          const flags = [
            !!options.audio,
            options.selfBrowserSurface === 'exclude',
            options.monitorTypeSurfaces === 'exclude',
            options.surfaceSwitching === 'exclude',
            !!options.preferCurrentTab,
          ]
          document.dispatchEvent(
            new CustomEvent('arc-choose-display', { detail: flags.map(Number).join('') }),
          )
        })
      }
    }
  }
  const observed = new WeakSet<Document>()
  // A site may run a player or call in a same-origin frame.
  // Keep the screen picker, call controls and automatic Picture in
  // Picture handler attached to the top-level document.
  function observe(doc: Document | null) {
    const view = doc?.defaultView
    if (!doc || !view || observed.has(doc) || view.origin !== window.origin) return
    observed.add(doc)
    const owner = doc === document ? undefined : { closed: false }
    if (owner)
      view.addEventListener('pagehide', (event) => {
        if (!event.isTrusted) return
        owner.closed = true
        signal()
      })
    function visit(frame: HTMLIFrameElement | HTMLFrameElement) {
      try {
        observe(frame.contentDocument)
      } catch {
        // A frame may navigate or freeze its globals while loading.
      }
    }
    doc.addEventListener(
      'load',
      (event) => {
        const node = event.target
        if (
          event.isTrusted &&
          (node instanceof view.HTMLIFrameElement || node instanceof view.HTMLFrameElement)
        )
          visit(node)
      },
      true,
    )
    doc.querySelectorAll<HTMLIFrameElement | HTMLFrameElement>('iframe,frame').forEach(visit)
    observeCapture?.(view, owner)
    observePlayback(doc, view)
    if (owner && view.navigator.mediaSession) {
      const actions: Handlers = new Map()
      embeddedControls.set(doc, actions)
      observeSession(view.navigator.mediaSession, actions)
    }
  }
  observe(document)
  return {
    stopSharing,
    startingAudio: () => starting,
    status(item?: HTMLMediaElement | null) {
      for (const ref of display) {
        const track = ref.deref()
        if (!track || track.readyState === 'ended') display.delete(ref)
      }
      let recording = false,
        mainCall = false,
        audio = false,
        video = false
      for (const ref of capture) {
        const t = ref.deref()
        const owner = t && embedded.get(t)
        if (!t || t.readyState === 'ended' || owner?.closed) {
          capture.delete(ref)
          continue
        }
        recording = true
        if (!owner) mainCall = true
        if (t.kind === 'audio' && t.enabled) audio = true
        if (t.kind === 'video' && t.enabled) video = true
      }
      if (!mainCall) microphone = camera = undefined
      const media = transport(item)
      return {
        display: display.size > 0,
        previous: media.has('previoustrack'),
        next: media.has('nexttrack'),
        play: media.has('play'),
        pause: media.has('pause'),
        callPicture: mainCall && callbacks.has('enterpictureinpicture'),
        call: recording
          ? {
              microphone: microphone ?? audio,
              camera: camera ?? video,
              canMicrophone: mainCall && callbacks.has('togglemicrophone'),
              canCamera: mainCall && callbacks.has('togglecamera'),
            }
          : undefined,
      }
    },
    invoke(action: string, item?: HTMLMediaElement | null) {
      const actions = playback.includes(action) ? transport(item) : callbacks
      const handler = actions.get(action)
      if (!handler) return false
      const details: MediaSessionActionDetails = { action: action as MediaSessionAction }
      if (action === 'enterpictureinpicture')
        Object.assign(details, { enterPictureInPictureReason: 'contentoccluded' })
      handler(details)
      return true
    },
  }
}

type Controls = ReturnType<typeof sessionControls>
let controls: Controls | undefined
try {
  if (location.protocol === 'https:' || location.protocol === 'http:')
    controls = contextBridge.executeInMainWorld({ func: sessionControls }) as Controls
} catch {
  // Embedded documents and some browser-owned pages have no Media Session.
}
export function startingAudio() {
  try {
    const element = controls?.startingAudio()
    // Electron wraps a native element in this isolated world even
    // when it belongs to another frame. Check its document separately.
    if (element instanceof HTMLAudioElement && !element.isConnected) return element
  } catch {
    // The element may have been adopted by another page.
  }
  return undefined
}
export function readSession(item?: HTMLMediaElement | null): Pick<
  MediaStatus,
  'next' | 'previous' | 'call'
> & {
  display?: boolean
  callPicture?: boolean
  play: boolean
  pause: boolean
} {
  try {
    if (controls) return controls.status(item)
  } catch {
    /* the frame has navigated */
  }
  return { previous: false, next: false, play: false, pause: false }
}
export function stopPresentation() {
  try {
    controls?.stopSharing()
  } catch {
    /* the requester has navigated */
  }
}
export function invokeSession(action: string, item?: HTMLMediaElement | null): boolean {
  try {
    return controls?.invoke(action, item) === true
  } catch {
    return false
  }
}
