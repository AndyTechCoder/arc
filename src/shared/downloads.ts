import type { Download } from './types'
import { hostOf } from './urls'
import { imageFormats } from './libraryMedia'
import { spring } from './spring'
export interface DownloadFile {
  image?: string
  kind?: string
  unavailable?: 'missing' | 'changed'
}

export type DownloadCursor = Pick<Download, 'started' | 'id'>
export interface DownloadQuery {
  profiles: string[]
  query: string
  before?: DownloadCursor
  firstImage?: boolean
}
export interface DownloadPage {
  items: Download[]
  next?: DownloadCursor
}
export const downloadMatches = (item: Download, query: string) =>
  (item.name + ' ' + item.source).toLowerCase().includes(query) ||
  !!item.arcDownload?.originalName?.toLowerCase().includes(query)
export type Point = { x: number; y: number }
// A 1,361 pt run with an 840 pt drop has a measured 90 pt rise.
// Lower clicks get a longer upswing. Seven short throws in the
// 502 × 592 pt recording cross the bin at about 1.19 seconds.
const longDropTime = Math.sqrt(180 / 2630) + Math.sqrt(1860 / 2630)
// A low launch fades in well before the apex. The arrow tilts a few
// degrees past vertical, then comes to rest on the floating button.
const reveal = spring(0.31, 0.92)
const turn = spring(2.88, 0.81, -45, 0, 126)
export const binHold = 30_000
export const trayPitch = 56
export const trayWait = 125
export const transferTime = 150
export const binSettle = 250
export const trayLimit = 4
export const trayLeave = 70
// Extra crossing time when the pointer stays on the Space buttons.
export const trayDockGrace = 480
export const trayMask = 170

// Solve y(t) = y₀ − v₀t + gt²/2 for the initial speed. On a tall
// display keep the short upswing. In a short window limit any extra
// rise so the disc does not spend the flight above the window.
export function downloadPath(origin: Point, destination: Point, detached = false) {
  const fall = destination.y - origin.y
  // Interpolate between the tall window, the floating button and the
  // short throw into the open Library. Only the last has extra air time.
  const lower = Math.max(0, Math.min(1, (840 - fall) / (840 - 175)))
  const low = detached ? 0 : Math.max(0, Math.min(1, (175 - fall) / (175 - 18)))
  const gravity = 2630 - 30 * lower - 20 * low
  const airtime = longDropTime + (1.19 - longDropTime) * low
  const speed = (gravity * airtime) / 2 - fall / airtime
  const rise = Math.max(90, Math.min(origin.y - 24, Math.max(0, speed) ** 2 / (2 * gravity)))
  const apex = Math.sqrt((2 * rise) / gravity)
  const contact = apex + Math.sqrt((2 * (rise + fall)) / gravity)
  // In the open sidebar, the disc passes through the file and keeps
  // falling at the same velocity until its trailing edge clears the window.
  const end = detached ? contact : apex + Math.sqrt((2 * (rise + fall + 43)) / gravity)
  const stretch = Math.max(0, Math.min(1, (rise - 90) / (310 - 90)))
  const peak = detached ? 46.5 : 48 - 0.75 * stretch
  function frame(ms: number) {
    const t = Math.max(0, Math.min(end, ms / 1000))
    const ascent = Math.min(1, t / apex)
    const descent = Math.max(0, (t - apex) / (contact - apex))
    const fade = t >= Math.min(apex, 0.31) ? 1 : Math.min(1, reveal(t * 1000)[0])
    const opacity = ascent + (fade - ascent) * stretch
    const straight = -45 * Math.max(0, 1 - (2 * t) / contact)
    const size = Math.max(8, 32 + (peak - 32) * ascent - (peak - (detached ? 21 : 10)) * descent)
    // The first frames of a steep throw are taller than they are wide.
    // Once visible, the two edges grow linearly from half and three
    // quarters of the peak size. They meet at the top and fall together.
    const extra = Math.max(0, fade - ascent) * stretch
    return {
      x: origin.x + ((destination.x - origin.x) * t) / contact,
      y: origin.y - rise + (gravity * (t - apex) ** 2) / 2,
      diameter: size - (32 - peak * 0.5) * extra,
      height: size + (peak * 0.75 - 32) * extra + 10 * (1 - fade) * stretch,
      opacity,
      angle: straight + (turn(t * 1000)[0] - straight) * stretch,
    }
  }
  return { apex: apex * 1000, contact: contact * 1000, duration: end * 1000, frame }
}

// Offsets from the floating Library button’s centre, sampled at 30 Hz.
// The incoming arrow drops below the box and rebounds onto its corner.
const rebound = [
  [0, 0],
  [-7, 20],
  [-10, 31],
  [-13, 35],
  [-10, 31],
  [-4, 21],
  [2, 12],
  [7, 3],
  [11, -6],
  [14, -11],
  [16, -15],
  [17, -17],
  [18, -18],
]
export function flightGeometry(source: Point, width: number, height: number, hidden = false) {
  const target = hidden ? { x: 53, y: height - 53 } : { x: 33, y: height - 37 }
  const start = { x: Math.max(0, Math.min(source.x, width)), y: Math.max(0, Math.min(source.y, height)) }
  const path = downloadPath(start, target, hidden)
  if (!hidden) {
    const { x, y } = path.frame(path.duration)
    return { ...path, start, end: { x, y } }
  }
  const end = { x: target.x + 18, y: target.y - 18 }
  const arrival = path.frame(path.duration)
  function frame(ms: number) {
    if (ms <= path.duration) return path.frame(ms)
    const position = Math.min(rebound.length - 1, (ms - path.duration) * 0.03)
    const index = Math.min(rebound.length - 2, Math.floor(position))
    const offset = (axis: number) =>
      rebound[index][axis] + (rebound[index + 1][axis] - rebound[index][axis]) * (position - index)
    return {
      ...arrival,
      x: target.x + offset(0),
      y: target.y + offset(1),
      angle: arrival.angle * (1 - position / (rebound.length - 1)),
    }
  }
  return { ...path, frame, start, end, duration: path.duration + (rebound.length - 1) / 0.03 }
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
  return d.state === 'progressing' || d.state === 'paused' || d.state === 'blocked'
}

// An explicit click on a single transfer may open ordinary documents
// and media. Never schedule an application, script, archive or disk image.
export function openableDownload(d: Pick<Download, 'path' | 'imported' | 'insecure'>) {
  return (
    !d.imported &&
    !d.insecure &&
    /\.(?:txt|pdf|jpe?g|png|gif|webp|heic|avif|mov|mp4|m4v|mp3|wav|m4a|flac)$/i.test(d.path)
  )
}

export function imageDownload(d: Download) {
  if (d.state !== 'completed' || d.imported || !d.path) return
  const extension = /\.([a-z0-9]+)$/i.exec(d.path)?.[1]?.toLowerCase()
  return extension && imageFormats.get(extension)
}

export function downloadFraction(d: Pick<Download, 'size' | 'bytes'>) {
  return d.size > 0 ? Math.max(0, Math.min(1, d.bytes / d.size)) : undefined
}

const megabytes = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, useGrouping: false })
const gigabytes = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  useGrouping: false,
})

// Round both sides to the same unit. A small trickle may read 0/1 KB
// even though the progress ring already has a short blue segment.
export function transferSize(received: number, total: number) {
  const size = Math.max(0, total, received)
  const unit = Math.max(1, Math.min(4, Math.floor(Math.log10(Math.max(size, 1)) / 3)))
  const value = (n: number) => {
    const scaled = Math.max(0, n) / 1000 ** unit
    if (unit === 1) return Math.round(scaled)
    return (unit === 2 ? megabytes : gigabytes).format(scaled)
  }
  return (
    value(received) + (total > 0 ? '/' + value(total) : '') + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][unit]
  )
}

// Keep both ends of a download name visible at the measured text width.
// Segment as composed characters, so a flag, accent or joined emoji never
// breaks in half when the cancel control takes part of the row.
export function fitDownloadName(name: string, width: number, measure: (text: string) => number) {
  if (measure(name) <= width) return name
  const parts = Array.from(
    new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(name),
    ({ segment }) => segment,
  )
  const clip = (count: number) =>
    parts.slice(0, Math.ceil(count / 2)).join('') +
    '…' +
    parts.slice(parts.length - Math.floor(count / 2)).join('')
  let from = 0
  let to = parts.length
  while (to - from > 1) {
    const count = (from + to) >> 1
    if (measure(clip(count)) <= width) from = count
    else to = count
  }
  return clip(from)
}

export function transferStatus(d: Download, now = Date.now()) {
  if (d.state === 'blocked') return 'Insecure download blocked'
  if (d.state === 'completed') return d.insecure ? 'Downloaded insecure file' : trayClock(d.started, now)
  if (!runningDownload(d)) {
    const host = hostOf(d.source)
    return (
      (d.state === 'cancelled' ? 'Cancelled' : 'Failed to Download') + (host ? ' · from ' + host : '')
    )
  }
  const label = transferSize(d.bytes, d.size)
  if (d.state === 'paused') return label + ' · Paused' + (d.openWhenDone ? ' · Open when done' : '')
  if (d.openWhenDone) return label + ' · Open when done'
  const rate = transferRate(d, now)
  if (rate <= 0 || d.size <= d.bytes) return label
  const seconds = Math.max(1, Math.round((d.size - d.bytes) / rate))
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(seconds / 3600)
  const remaining = hours
    ? hours + 'h ' + (minutes % 60) + 'min'
    : minutes
      ? minutes + 'min ' + (seconds % 60) + 's'
      : seconds + 's'
  return label + ' · ' + remaining
}

function transferRate(d: Download, now: number) {
  return d.bytesPerSecond || d.bytes / Math.max(1, (now - d.started) / 1000)
}

export function downloadSpeed(d: Download, now = Date.now()) {
  if (d.state !== 'progressing') return
  const rate = transferRate(d, now)
  return (rate < 1000 ? Math.round(rate) + ' B' : transferSize(rate, 0)) + '/s'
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
