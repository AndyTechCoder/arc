import { randomUUID } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, extname, isAbsolute } from 'node:path'
import { fileAddress, localFile, documentFormats as formats } from '../shared/localFile'
import { byteStream } from './byteStream'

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
