import { contextBridge } from 'electron'
import type { MediaStatus } from '../shared/bridge'

// The page owns its Media Session callbacks. Electron doesn't expose them
// on WebContents. Observe registration in the page's world while leaving
// the original browser API, return values and permission flow in place.
// The only things coming back are booleans and a way to invoke an action
// in this same document. No privileged functions are passed to the site.
function sessionControls() {
  const session = navigator.mediaSession
  const callbacks = new Map<string, MediaSessionActionHandler>()
  const capture = new Set<WeakRef<MediaStreamTrack>>()
  let microphone: boolean | undefined
  let camera: boolean | undefined
  const signal = () => document.dispatchEvent(new Event('arc-session-change'))
  if (session) {
    session.setActionHandler = new Proxy(session.setActionHandler, {
      apply(target, self, args: [MediaSessionAction, MediaSessionActionHandler | null]) {
        const result = Reflect.apply(target, self, args)
        if (self === session) {
          const [action, handler] = args
          if (handler) callbacks.set(action, handler)
          else callbacks.delete(action)
          signal()
        }
        return result
      },
    })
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
  const devices = navigator.mediaDevices
  // Only track a capture the page started successfully. Do not enumerate
  // devices, open streams, or move media data between worlds.
  if (devices?.getUserMedia) {
    const known = new WeakSet<MediaStreamTrack>()
    function follow(track: MediaStreamTrack) {
      if (known.has(track) || track.readyState === 'ended') return
      known.add(track)
      capture.add(new WeakRef(track))
      track.addEventListener('ended', signal, { once: true })
    }
    // Some call clients keep a clone alive after stopping the original.
    // Stopping a track directly does not fire its 'ended' event.
    const tracks = MediaStreamTrack.prototype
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
        if (known.has(self)) follow(copy)
        return copy
      },
    })
    MediaStream.prototype.clone = new Proxy(MediaStream.prototype.clone, {
      apply(target, self, args) {
        const copy = Reflect.apply(target, self, args)
        const originals = self.getTracks() as MediaStreamTrack[]
        for (const [i, track] of copy.getTracks().entries()) {
          if (known.has(originals[i]) && originals[i].kind === track.kind) follow(track)
        }
        return copy
      },
    })
    devices.getUserMedia = new Proxy(devices.getUserMedia, {
      apply(target, self, args: [MediaStreamConstraints]) {
        const result = Reflect.apply(target, self, args)
        if (self === devices)
          void result.then(
            (stream: MediaStream) => {
              for (const track of stream.getTracks()) follow(track)
              signal()
            },
            () => {},
          )
        return result
      },
    })
  }
  return {
    status() {
      let recording = false,
        audio = false,
        video = false
      for (const ref of capture) {
        const t = ref.deref()
        if (!t || t.readyState === 'ended') {
          capture.delete(ref)
          continue
        }
        recording = true
        if (t.kind === 'audio' && t.enabled) audio = true
        if (t.kind === 'video' && t.enabled) video = true
      }
      if (!recording) microphone = camera = undefined
      return {
        previous: callbacks.has('previoustrack'),
        next: callbacks.has('nexttrack'),
        play: callbacks.has('play'),
        pause: callbacks.has('pause'),
        call: recording
          ? {
              microphone: microphone ?? audio,
              camera: camera ?? video,
              canMicrophone: callbacks.has('togglemicrophone'),
              canCamera: callbacks.has('togglecamera'),
            }
          : undefined,
      }
    },
    invoke(action: string) {
      const handler = callbacks.get(action)
      if (!handler) return false
      handler({ action: action as MediaSessionAction })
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
export function readSession(): Pick<MediaStatus, 'next' | 'previous' | 'call'> & {
  play: boolean
  pause: boolean
} {
  try {
    if (controls) return controls.status()
  } catch {
    /* the frame has navigated */
  }
  return { previous: false, next: false, play: false, pause: false }
}
export function invokeSession(action: string): boolean {
  try {
    return controls?.invoke(action) === true
  } catch {
    return false
  }
}
