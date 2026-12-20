import type { Session, WebContents } from 'electron'

// Electron does not report per-renderer wire totals. Use the completed
// response sizes as a rate estimate while the manager is being viewed.
// Keep only aggregate byte counts, never URLs or headers.
type Sample = { period: number; bytes: number }
const samples = new WeakMap<WebContents, Sample[]>()
const watching = new Map<Session, NodeJS.Timeout>()
const interval = 500

export function observeTraffic(ses: Session) {
  const timer = watching.get(ses)
  if (timer) {
    timer.refresh()
    return
  }
  ses.webRequest.onCompleted({ urls: ['http://*/*', 'https://*/*'] }, (request) => {
    const guest = request.webContents
    if (
      !guest ||
      guest.isDestroyed() ||
      request.fromCache ||
      request.method === 'HEAD' ||
      request.statusCode === 304 ||
      !request.responseHeaders
    )
      return
    const length = Object.entries(request.responseHeaders).find(
      ([key]) => key.toLowerCase() === 'content-length',
    )
    const bytes = Number(length?.[1][0])
    if (!Number.isSafeInteger(bytes) || bytes <= 0) return
    const period = Math.floor(performance.now() / interval)
    const series = samples.get(guest) ?? []
    const last = series.at(-1)
    if (last?.period === period) last.bytes += bytes
    else {
      series.push({ period, bytes })
      if (series.length > 4) series.shift()
      samples.set(guest, series)
    }
  })
  watching.set(
    ses,
    setTimeout(() => {
      ses.webRequest.onCompleted(null)
      watching.delete(ses)
    }, 4000).unref(),
  )
}
export function recentRate(guest: WebContents) {
  const period = Math.floor(performance.now() / interval)
  const bytes =
    samples.get(guest)?.reduce((sum, s) => sum + (period - s.period < 4 ? s.bytes : 0), 0) ?? 0
  return Math.round(bytes / 2)
}
