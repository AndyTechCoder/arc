import type { ArcMediaTime } from './types'

// A tab may remember the opaque reference to one user-selected document.
// No part of this address can be used to derive a filesystem location.
const scheme = 'arc-file://'
const name =
  /^arc-file:\/\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})\/([^/?#\\]+)(?:#.*)?$/
export function fileAddress(id: string, filename: string) {
  return scheme + id + '/' + encodeURIComponent(filename)
}
export function localFile(input: string) {
  if (!input.startsWith(scheme)) return
  const found = name.exec(input)
  if (!found) return
  try {
    const title = decodeURIComponent(found[2])
    if (!title || title.startsWith('.') || /[/\\\u0000-\u001f\u007f]/.test(title)) return
    const url = fileAddress(found[1], title)
    return input.split('#', 1)[0] === url ? { id: found[1], title, url } : undefined
  } catch {
    return
  }
}
export function filePartition(url: string, profileId: string, incognito: boolean) {
  const file = localFile(url)
  return file && 'document-' + (incognito ? 'private-' : '') + profileId + '-' + file.id
}

// A path typed in the Command Bar can suggest a starting point for a
// native picker. It must not become a search or an automatic grant.
export function fileHint(input: string) {
  return /^(?:file:|arc-file:|~?\/|[a-z]:[\\/]|\\\\)/i.test(input.trim())
}

const text = 'text/plain; charset=utf-8'
export const documentFormats = new Map(
  Object.entries({
    html: 'text/html',
    htm: 'text/html',
    xhtml: 'application/xhtml+xml',
    xht: 'application/xhtml+xml',
    mht: 'multipart/related',
    mhtml: 'multipart/related',
    pdf: 'application/pdf',
    txt: text,
    md: text,
    csv: text,
    json: text,
    log: text,
    css: text,
    js: text,
    ts: text,
    yaml: text,
    yml: text,
    xml: text,
    svg: 'image/svg+xml',
    png: 'image/png',
    gif: 'image/gif',
    jpeg: 'image/jpeg',
    jpg: 'image/jpeg',
    bmp: 'image/bmp',
    webp: 'image/webp',
    avif: 'image/avif',
    ico: 'image/x-icon',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    mov: 'video/quicktime',
    webm: 'video/webm',
    ogv: 'video/ogg',
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    wav: 'audio/wav',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
    flac: 'audio/flac',
  }),
)

export function mediaKind(title: string) {
  const dot = title.lastIndexOf('.')
  if (dot < 1) return
  const kind = documentFormats.get(title.slice(dot + 1).toLowerCase())?.split('/')[0]
  if (kind !== 'audio' && kind !== 'video') return
  return kind
}

export function localMedia(url: string) {
  const file = localFile(url)
  if (!file) return
  const kind = mediaKind(file.title)
  if (!kind) return
  return { ...file, kind } as const
}

// Keep only simple normal play times, with millisecond precision. Do not
// replay fragment parameters, tracks, names or script-visible free text.
const maxMillis = 0x7fff_ffff * 1000
function milliseconds(text: string) {
  const found = /^((?:\d{1,6}:)?[0-5]\d:[0-5]\d|\d{1,10})(?:\.(\d{1,3}))?$/.exec(text)
  if (!found) return NaN
  const seconds = found[1].split(':').reduce((n, part) => n * 60 + Number(part), 0)
  return seconds * 1000 + Number((found[2] ?? '').padEnd(3, '0'))
}

export function validMediaTime(time: ArcMediaTime | undefined): time is ArcMediaTime {
  if (!time) return false
  const { startMs, endMs } = time
  return (
    Number.isInteger(startMs) &&
    startMs >= 0 &&
    startMs <= maxMillis &&
    (endMs === undefined
      ? startMs > 0
      : Number.isInteger(endMs) && endMs > startMs && endMs <= maxMillis)
  )
}

export function importedMediaTime(address: string, name: string) {
  if (!mediaKind(name)) return
  const hash = URL.parse(address)?.hash
  if (!hash || hash.length > 64) return
  const times = /^#t=(?:npt:)?([\d.:]*)(?:,([\d.:]+))?$/.exec(hash)
  if (!times) return
  const startMs = times[1] ? milliseconds(times[1]) : 0
  const time = times[2] ? { startMs, endMs: milliseconds(times[2]) } : { startMs }
  return validMediaTime(time) ? time : undefined
}

function playTime(ms: number) {
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(ms / 3600000),
    m = Math.floor(ms / 60000) % 60
  const decimal = (ms % 1000) / 1000
  return (
    (h ? h + ':' + pad(m) : String(m)) +
    ':' +
    pad(Math.floor(ms / 1000) % 60) +
    (decimal ? String(decimal).slice(1) : '')
  )
}
export function mediaTimeLabel(time: ArcMediaTime) {
  if (!validMediaTime(time)) return ''
  return playTime(time.startMs) + (time.endMs === undefined ? '' : '–' + playTime(time.endMs))
}

export function validPDFPage(page: unknown): page is number {
  return typeof page === 'number' && Number.isInteger(page) && page > 0 && page <= 0x7fff_ffff
}

// Only a numeric page from a PDF destination survives a switch. Never
// replay arbitrary fragments in an HTML, SVG or other local document.
export function importedPDFPage(address: string, name: string) {
  if (!/\.pdf$/i.test(name)) return
  const hash = URL.parse(address)?.hash
  const page = hash ? Number(/^#page=(\d{1,10})$/i.exec(hash)?.[1]) : 0
  return validPDFPage(page) ? page : undefined
}

// An imported sidebar never authorizes a path. Keep only a display name
// for a supported document and let the user choose the actual file later.
export function importedFilename(value: string) {
  if (!/^file:\/\/\/[^/\\]/i.test(value) || /[\\\u0000-\u001f\u007f]/.test(value)) return
  const url = URL.parse(value)
  if (!url || url.hostname || url.search) return
  try {
    const name = decodeURIComponent(url.pathname.split('/').at(-1) ?? '')
    if (
      !name ||
      name.length > 255 ||
      name.startsWith('.') ||
      /[/\\\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(name)
    )
      return
    const dot = name.lastIndexOf('.')
    if (dot > 0 && documentFormats.has(name.slice(dot + 1).toLowerCase())) return name
    return
  } catch {
    return
  }
}
