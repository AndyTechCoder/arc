import { ipcRenderer } from 'electron'
import { isFloating } from '../shared/shadowMedia'
import { enforceTime, validVideoAction, type VideoStatus } from '../shared/picture'

// Only the browser's own Picture-in-Picture events can create a controller.
// The page keeps its original video, audio, buffering and Media Session.
let watch: ((owner: Document, player?: HTMLVideoElement) => void) | undefined
export function watchVideoPicture(owner: Document, player?: HTMLVideoElement) {
  watch?.(owner, player)
}
if (process.platform === 'darwin' && window === window.top) {
  let current: { video: HTMLVideoElement; token: string; close: () => void } | undefined
  const attach = (video: HTMLVideoElement) => {
    if (current?.video === video) return
    current?.close()
    const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    const events = [
      'playing',
      'pause',
      'durationchange',
      'resize',
      'ratechange',
      'seeking',
      'seeked',
      'waiting',
      'ended',
    ]
    const update = () => {
      if (current?.token !== token) return
      if (!isFloating(video)) {
        current.close()
        return
      }
      const status: VideoStatus = {
        token,
        width: video.videoWidth,
        height: video.videoHeight,
        presentedWidth: video.getBoundingClientRect().width,
        time: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        rate: video.readyState >= 3 ? video.playbackRate : 0,
        paused: video.paused || video.ended,
      }
      ipcRenderer.send('arc:video-picture', status)
    }
    const timer = setInterval(update, 650)
    const close = () => {
      if (current?.token !== token) return
      current = undefined
      clearInterval(timer)
      for (const type of events) video.removeEventListener(type, update)
      video.removeEventListener('leavepictureinpicture', update, true)
      ipcRenderer.send('arc:video-picture-ended', token)
    }
    current = { token, video, close }
    // Retire the native controls before a site's own exit handler.
    video.addEventListener('leavepictureinpicture', update, true)
    for (const type of events) video.addEventListener(type, update)
    update()
  }
  const observed = new WeakSet<HTMLVideoElement>()
  watch = (owner, player) => {
    if (player) {
      if (observed.has(player)) return
      observed.add(player)
      player.addEventListener('enterpictureinpicture', (event) => {
        if (event.isTrusted && isFloating(player)) attach(player)
      })
      return
    }
    owner.addEventListener(
      'enterpictureinpicture',
      (event) => {
        const video = owner.pictureInPictureElement
        if (event.isTrusted && video?.localName === 'video') attach(video as HTMLVideoElement)
      },
      true,
    )
    owner.defaultView?.addEventListener('pagehide', (event) => {
      if (event.isTrusted && (owner === document || current?.video.ownerDocument === owner))
        current?.close()
    })
  }
  ipcRenderer.on('arc:video-control', (_, token: string, action: unknown) => {
    if (!current || token !== current.token || !validVideoAction(action)) return
    const { video } = current
    if (!isFloating(video)) return
    if (action === 'back' || action === 'minimize' || action === 'close') {
      if (action === 'close') video.pause()
      void video.ownerDocument.exitPictureInPicture().catch(() => {})
    } else if (action === 'toggle' || action === 'play' || action === 'pause') {
      if (action === 'pause' || (action === 'toggle' && !video.paused)) video.pause()
      else void video.play().catch(() => {})
    } else if (Number.isFinite(video.duration) && video.duration > 0) {
      const next =
        typeof action === 'object' ? action.seek : video.currentTime + (action === 'later' ? 15 : -15)
      video.currentTime = enforceTime(next, video.duration)
    }
  })
}
