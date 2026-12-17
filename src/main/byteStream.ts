import { Readable } from 'node:stream'
import type { FileHandle } from 'node:fs/promises'
import { mediaRange } from './mediaIndex'

// Take ownership of an open descriptor. Even for a seek, never re-open a
// pathname between checking its file identity and streaming its contents.
export async function byteStream(
  req: Request,
  handle: FileHandle,
  size: number,
  mime: string,
  protection: Record<string, string>,
  signal?: AbortSignal,
) {
  let streaming = false
  try {
    const part = mediaRange(req.headers.get('range'), size)
    if (!part && (size || req.headers.has('range')))
      return new Response(null, {
        status: 416,
        headers: { ...protection, 'Content-Range': 'bytes */' + size },
      })
    const headers = new Headers({
      ...protection,
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Content-Length': '0',
    })
    if (!part) return new Response(null, { headers })
    const { start, end, status } = part
    headers.set('Content-Length', String(end - start + 1))
    if (status === 206) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
    if (req.method === 'HEAD') return new Response(null, { status, headers })
    const reader = handle.createReadStream({
      start,
      end,
      signal: signal ? AbortSignal.any([req.signal, signal]) : req.signal,
    })
    const response = new Response(Readable.toWeb(reader) as ReadableStream<Uint8Array>, {
      headers,
      status,
    })
    streaming = true
    return response
  } finally {
    if (!streaming) await handle.close()
  }
}
