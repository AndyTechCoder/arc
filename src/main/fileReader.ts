import { randomUUID } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, extname, isAbsolute } from 'node:path'
import { fileAddress, localFile } from '../shared/localFile'
import { byteStream } from './byteStream'

const text = 'text/plain; charset=utf-8'
const formats = new Map(
  Object.entries({
    html: 'text/html',
    htm: 'text/html',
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
export const fileExtensions = [...formats.keys()]

function format(path: string) {
  return formats.get(extname(path).slice(1).toLowerCase())
}
export type ChosenFile = { id: string; path: string; identity: string }

function identity(info: BigIntStats) {
  if (!info.isFile() || info.nlink !== 1n || info.size > BigInt(Number.MAX_SAFE_INTEGER)) return
  return [info.dev, info.ino, info.birthtimeNs].join(':')
}

export async function selectFile(path: string) {
  if (!isAbsolute(path) || !format(path)) return
  const id = randomUUID()
  const address = localFile(fileAddress(id, basename(path)))
  if (!address) return
  const info = await lstat(path, { bigint: true })
  const key = identity(info)
  return key ? { address, file: { id, path, identity: key } } : undefined
}

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-DNS-Prefetch-Control': 'off',
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: data:",
    'font-src data:',
    "object-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
}

// A refreshed document may contain a user's latest edits. A new file,
// symlink or special device in place of the chosen one needs a new choice.
export async function readDocument(req: Request, file?: ChosenFile) {
  const mime = file && format(file.path)
  const unavailable = () => new Response(null, { status: 404, headers })
  if (
    !file ||
    !mime ||
    !['GET', 'HEAD'].includes(req.method) ||
    localFile(req.url)?.url !== fileAddress(file.id, basename(file.path))
  )
    return unavailable()
  try {
    const info = await lstat(file.path, { bigint: true })
    if (identity(info) !== file.identity) return unavailable()
    const handle = await open(
      file.path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    let streaming = false
    try {
      const current = await handle.stat({ bigint: true })
      if (identity(current) !== file.identity) return unavailable()
      streaming = true
      return await byteStream(req, handle, Number(current.size), mime, headers)
    } finally {
      if (!streaming) await handle.close()
    }
  } catch {
    return unavailable()
  }
}
