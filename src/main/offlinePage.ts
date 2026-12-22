import type { Session, WebContents } from 'electron'
import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import { mediaRange } from './mediaIndex'
import { readDocument, type ChosenFile } from './fileReader'
import { maxArchive, type ArchivePart } from './archiveMime'
import { loadResources, type SavedResources } from './archiveResources'
import type { ArchiveAsset } from './archiveMarkup'

type Archive = (ArchiveAsset | null)[]
const policy = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-DNS-Prefetch-Control': 'off',
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'none'",
    "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "media-src 'self' data:",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
}

function display(req: Request, item: ArchiveAsset) {
  const size = item.data.byteLength
  const part = mediaRange(req.headers.get('range'), size)
  if (!part)
    return new Response(null, {
      status: 416,
      headers: { ...policy, 'Content-Range': 'bytes */' + size },
    })
  const { start, end, status } = part
  const headers = new Headers({
    ...policy,
    'Content-Type': item.type,
    'Content-Length': String(end - start + 1),
    'Accept-Ranges': 'bytes',
  })
  if (status === 206) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  return new Response(req.method === 'HEAD' ? null : item.data.slice(start, end + 1), {
    status,
    headers,
  })
}

type View = { users: number; clear: () => void }
const views = new WeakMap<Session, View>()
export function trackOfflinePage(guest: WebContents) {
  const view = views.get(guest.session)
  if (!view) return
  view.users++
  guest.once('destroyed', () => {
    if (!--view.users) view.clear()
  })
}

async function parse(input: Uint8Array | ArchivePart[], root: string, signal: AbortSignal) {
  if (signal.aborted) return null
  return new Promise<Archive | null>((resolve) => {
    const transferList = Array.isArray(input)
      ? input.map((p) => p.data.buffer as ArrayBuffer)
      : [input.buffer as ArrayBuffer]
    const job = new Worker(join(__dirname, 'web-archive.cjs'), {
      name: 'web-archive',
      workerData: { input, root },
      transferList,
      resourceLimits: { maxOldGenerationSizeMb: 384 },
    })
    let done = false
    const cancel = () => finish(null)
    const timeout = setTimeout(cancel, 15000)
    function finish(value: Archive | null) {
      if (done) return
      done = true
      signal.removeEventListener('abort', cancel)
      clearTimeout(timeout)
      void job.terminate()
      resolve(value)
    }
    signal.addEventListener('abort', cancel, { once: true })
    job.once('error', cancel)
    job.once('exit', cancel)
    job.once('message', finish)
  })
}

export function offlinePage(
  session: Session,
  id: string,
  url: string,
  file: () => ChosenFile | undefined,
  saved?: (file: ChosenFile) => SavedResources | undefined,
) {
  const root = 'arc-file://' + id + '/resources/'
  let assets: Archive | undefined
  let reading: AbortController | undefined
  const clear = () => {
    reading?.abort()
    reading = undefined
    assets = undefined
  }
  views.set(session, { users: 0, clear })
  const index = (path: string) => {
    const suffix = path.startsWith(root) ? path.slice(root.length) : ''
    return /^[1-9]\d{0,3}$/.test(suffix) ? Number(suffix) : 0
  }
  return {
    accepts: (path: string) => !!assets?.[index(path)] && !!index(path),
    async read(req: Request) {
      if (!['HEAD', 'GET'].includes(req.method)) return Response.error()
      const key = index(req.url)
      if (key) {
        const part = assets?.[key]
        return part ? display(req, part) : Response.error()
      }
      if (req.url.split('#', 1)[0] !== url) return Response.error()
      clear()
      const job = (reading = new AbortController())
      const chosen = file()
      const response = await readDocument(new Request(url), chosen)
      if (!response.ok) return Response.error()
      let archive: Archive | null = null
      if (Number(response.headers.get('Content-Length')) <= maxArchive) {
        const body = new Uint8Array(await response.arrayBuffer())
        const input =
          saved && chosen ? await loadResources(url, chosen, saved(chosen), body, job.signal) : body
        archive = await parse(input, root, job.signal)
      } else await response.body?.cancel()
      if (job.signal.aborted || job !== reading) return Response.error()
      reading = undefined
      if (!archive?.[0])
        return new Response('This web archive is incomplete, unsupported or larger than 96 MB.', {
          status: 422,
          headers: { ...policy, 'Content-Type': 'text/plain; charset=utf-8' },
        })
      assets = archive
      return display(req, archive[0])
    },
  }
}
