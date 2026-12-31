import { setTimeout as delay } from 'node:timers/promises'
import type { WebContents } from 'electron'

export interface PlaybackPoint {
  key: string
  seconds: number
  duration: number
  playing: boolean
  muted: boolean
  volume: number
  speed: number
}

// Runs in an isolated world. A one-way digest lets the receiving document
// match a media resource without sending signed source URLs to the host.
// Never try to recreate streams, DRM, device access or blob URLs.
async function playback(url: string, restore?: PlaybackPoint[]) {
  if (location.href !== url || !crypto.subtle) return
  const media = () => Array.from(document.querySelectorAll<HTMLMediaElement>('video,audio'))
  async function identity(el: HTMLMediaElement) {
    if (
      el.srcObject ||
      el.mediaKeys ||
      !/^https?:\/\//.test(el.currentSrc) ||
      el.currentSrc.length > 8192
    )
      return
    const source = el.currentSrc
    const bytes = new TextEncoder().encode(el.tagName + ' ' + source)
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    if (!el.isConnected || source !== el.currentSrc || location.href !== url) return
    return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('')
  }
  const ready = (el: HTMLMediaElement) =>
    el.readyState >= 1 && Number.isFinite(el.duration) && el.duration > 5 && !el.ended
  if (!restore) {
    const points: PlaybackPoint[] = []
    const playing = media().filter((el) => ready(el) && (!el.paused || el.currentTime > 0))
    for (const el of playing.slice(0, 4)) {
      const key = await identity(el)
      if (!key || !ready(el)) continue
      points.push({
        key,
        seconds: el.currentTime,
        duration: el.duration,
        playing: !el.paused,
        volume: el.volume,
        muted: el.muted,
        speed: el.playbackRate,
      })
    }
    return points
  }

  const controller = new AbortController()
  const { signal } = controller
  const seen = new WeakSet<HTMLMediaElement>()
  // A reloaded fallback view has lost the original document's activation.
  // Keep the blocked element and its source inside this isolated world.
  const world = globalThis as typeof globalThis & { resumeBlockedMedia?: (play: boolean) => boolean }
  let report!: (blocked: boolean) => void
  const blocked = new Promise<boolean>((resolve) => {
    report = resolve
  })
  const stop = () => controller.abort()
  const timer = setTimeout(stop, 5000)
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer)
      delete world.resumeBlockedMedia
      report(false)
    },
    { once: true },
  )
  // Interacting with the new page takes precedence over a late player.
  for (const type of ['pointerdown', 'keydown', 'pagehide'])
    window.addEventListener(type, stop, { signal, capture: true })
  async function match(el: HTMLMediaElement) {
    if (!ready(el) || seen.has(el) || signal.aborted) return
    seen.add(el)
    const key = await identity(el)
    if (!key || !ready(el) || signal.aborted) return
    const i = restore!.findIndex((p) => p.key === key && Math.abs(p.duration - el.duration) < 0.25)
    if (i === -1) return
    const [point] = restore!.splice(i, 1)
    if (!point.playing) el.pause()
    el.volume = point.volume
    el.muted = point.muted
    el.playbackRate = point.speed
    el.currentTime = Math.min(el.duration, point.seconds)
    if (point.playing && el.paused) {
      const source = el.currentSrc
      try {
        await el.play()
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === 'NotAllowedError' &&
          !signal.aborted &&
          !world.resumeBlockedMedia
        ) {
          world.resumeBlockedMedia = (play) => {
            if (
              signal.aborted ||
              document.hidden ||
              location.href !== url ||
              !el.isConnected ||
              el.currentSrc !== source ||
              !el.paused ||
              !ready(el)
            )
              return false
            if (play) {
              stop()
              void el.play().catch(() => {})
            }
            return true
          }
          el.addEventListener('play', stop, { once: true, signal })
          el.addEventListener('emptied', stop, { once: true, signal })
          report(true)
        }
      }
    }
  }
  document.addEventListener(
    'loadedmetadata',
    (e) => {
      if (e.target instanceof HTMLMediaElement) void match(e.target).catch(() => {})
    },
    { signal, capture: true },
  )
  for (const el of media()) void match(el).catch(() => {})
  return blocked
}

function run(guest: WebContents, url: string, points?: PlaybackPoint[]) {
  const args = points ? [url, points] : [url]
  const code = '(' + playback.toString() + ')(...' + JSON.stringify(args) + ')'
  return guest.executeJavaScriptInIsolatedWorld(218, [{ code }]).catch(() => undefined)
}

export async function readPlayback(
  guest: WebContents,
  url: string,
): Promise<PlaybackPoint[] | undefined> {
  if (guest.isDestroyed() || guest.isLoadingMainFrame() || guest.getURL() !== url) return
  // A stalled player must not hold up changing windows.
  const points = await Promise.race([run(guest, url), delay(150, undefined, { ref: false })])
  return Array.isArray(points) && points.length ? points : undefined
}

export async function resumePlayback(guest: WebContents, url: string, points: PlaybackPoint[]) {
  if (guest.isDestroyed() || guest.getURL() !== url) return false
  return (await run(guest, url, points)) === true
}

// Only the shell's Resume button supplies activation. A stale notice must
// never activate a replacement document or a different media source.
export async function playAfterHandoff(guest: WebContents, url: string | undefined) {
  const valid = () => !guest.isDestroyed() && !guest.isLoadingMainFrame() && guest.getURL() === url
  if (!valid()) return
  const frame = guest.mainFrame
  const attempt = (play: boolean) =>
    guest
      .executeJavaScriptInIsolatedWorld(
        218,
        [{ code: 'globalThis.resumeBlockedMedia?.(' + play + ')' }],
        play,
      )
      .catch(() => false)
  if ((await attempt(false)) && valid() && guest.mainFrame === frame) await attempt(true)
}
