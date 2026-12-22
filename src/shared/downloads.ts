import type { Download } from './types'
import { hostOf } from './urls'
export interface DownloadFile {
  image?: string
  unavailable?: 'missing' | 'changed'
}

export type DownloadCursor = Pick<Download, 'started' | 'id'>
export interface DownloadQuery {
  profiles: string[]
  query: string
  before?: DownloadCursor
}
export interface DownloadPage {
  items: Download[]
  next?: DownloadCursor
}
export const downloadMatches = (item: Download, query: string) =>
  (item.name + ' ' + item.source).toLowerCase().includes(query)
export type Point = { x: number; y: number }
const gravity = 2630
const launchHeight = 90
const apex = Math.sqrt((2 * launchHeight) / gravity)
export const binHold = 30_000
export const trayPitch = 56
export const trayWait = 200
export const transferTime = 150
export const binSettle = 250
export const trayLimit = 4
export const trayLeave = 70
// Extra crossing time when the pointer stays on the Space buttons.
export const trayDockGrace = 480
export const trayMask = 170

// Solve y(t)=y₀−v₀t+gt²/2 at the descending intersection with the
// destination. Parameterizing x by elapsed time keeps its speed constant.
export function downloadPath(origin: Point, destination: Point) {
  const drop = Math.max(0, launchHeight + destination.y - origin.y)
  const end = apex + Math.sqrt((2 * drop) / gravity)
  function frame(ms: number) {
    const t = Math.max(0, Math.min(end, ms / 1000))
    const ascent = Math.min(1, t / apex)
    const descent = Math.max(0, (t - apex) / (end - apex))
    return {
      x: origin.x + ((destination.x - origin.x) * t) / end,
      y: origin.y - launchHeight + (gravity * (t - apex) ** 2) / 2,
      diameter: 32 + 16 * ascent - 48 * descent,
      opacity: ascent,
      angle: -45 * Math.max(0, 1 - (2 * t) / end),
    }
  }
  return { apex: apex * 1000, duration: end * 1000, frame }
}

export function flightGeometry(source: Point, width: number, height: number, hidden = false) {
  const end = { x: hidden ? 18 : 33, y: height - 37 }
  const start = { x: Math.max(0, Math.min(source.x, width)), y: Math.max(0, Math.min(source.y, height)) }
  return { ...downloadPath(start, end), start, end }
}

export function trayClock(started: number, now = Date.now(), locale?: string) {
  const elapsed = Math.max(0, Math.floor((now - started) / 1000))
  if (elapsed < 2) return 'Just now'
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'always', style: 'long' })
  const [secs, unit] =
    elapsed < 60
      ? ([1, 'second'] as const)
      : elapsed < 3600
        ? ([60, 'minute'] as const)
        : elapsed < 86400
          ? ([3600, 'hour'] as const)
          : ([86400, 'day'] as const)
  return format.format(-Math.floor(elapsed / secs), unit)
}

export function runningDownload(d: Pick<Download, 'state'>) {
  return d.state === 'progressing' || d.state === 'paused'
}

// An explicit click on a single transfer may open ordinary documents
// and media. Never schedule an application, script, archive or disk image.
export function openableDownload(d: Pick<Download, 'path' | 'imported'>) {
  return (
    !d.imported &&
    /\.(?:txt|pdf|jpe?g|png|gif|webp|heic|avif|mov|mp4|m4v|mp3|wav|m4a|flac)$/i.test(d.path)
  )
}

export function downloadFraction(d: Pick<Download, 'size' | 'bytes'>) {
  return d.size > 0 ? Math.max(0, Math.min(1, d.bytes / d.size)) : undefined
}

// Round both sides to the same unit. A small trickle may read 0/1 KB
// even though the progress ring already has a short blue segment.
export function transferSize(received: number, total: number) {
  const size = Math.max(0, total, received)
  const unit = Math.max(1, Math.min(4, Math.floor(Math.log10(Math.max(size, 1)) / 3)))
  const value = (n: number) =>
    Number((Math.max(0, n) / 1000 ** unit).toFixed(unit === 1 || size >= 100 * 1000 ** unit ? 0 : 1))
  return (
    value(received) + (total > 0 ? '/' + value(total) : '') + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][unit]
  )
}

export function transferStatus(d: Download, now = Date.now()) {
  if (d.state === 'completed') return trayClock(d.started, now)
  if (!runningDownload(d)) {
    const host = hostOf(d.source)
    return (
      (d.state === 'cancelled' ? 'Cancelled' : 'Failed to Download') + (host ? ' · from ' + host : '')
    )
  }
  const label = transferSize(d.bytes, d.size)
  if (d.state === 'paused') return label + ' · Paused' + (d.openWhenDone ? ' · Open when done' : '')
  if (d.openWhenDone) return label + ' · Open when done'
  const rate = d.bytesPerSecond || d.bytes / Math.max(1, (now - d.started) / 1000)
  if (rate <= 0 || d.size <= d.bytes) return label
  const seconds = Math.max(1, Math.round((d.size - d.bytes) / rate))
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(seconds / 3600)
  const remaining = hours
    ? hours + 'h ' + (minutes % 60) + 'm'
    : minutes
      ? minutes + 'm ' + (seconds % 60) + 's'
      : seconds + 's'
  return label + ' · ' + remaining
}

export function libraryProgress(d: Download) {
  if (d.state !== 'progressing') return transferStatus(d)
  const rate = d.bytesPerSecond
  const speed =
    rate && rate > 0
      ? ' · ' + (rate < 1000 ? Math.round(rate) + ' B' : transferSize(rate, 0)) + '/s'
      : ''
  return transferSize(d.bytes, d.size) + speed + (d.openWhenDone ? ' · Open when done' : '')
}

export interface FolderItem {
  id: string
  directory: boolean
  name: string
  modified: number
}
export type FolderRequest = { profileId: string } & (
  | { op: 'status' | 'watch' | 'leave' | 'enable' | 'disable' | 'reset' }
  | { op: 'show' | 'open' | 'hide' | 'drag' | 'icon'; id: string; trayOrder?: number }
)
export interface FolderResult {
  enabled: boolean
  hidden: number
  blocked?: boolean
  files: FolderItem[]
  icon?: string
}
