import type { Easel } from '../../shared/types'
import { request, toast } from '../store'
import { elements } from '../../shared/easel'
import { references } from '../../shared/easelExport'
import { easelPNG } from './easelDocument'
import type { BoardInput, PublishRequest } from './export/publisher'

export function bounds(doc: Easel) {
  const list = elements(doc)
  const left = list.length ? Math.min(...list.map((o) => o.x)) - 48 : 0
  const top = list.length ? Math.min(...list.map((o) => o.y)) - 48 : 0
  const width = Math.max(720, ...list.map((o) => o.x + o.width - left + 48))
  const height = Math.max(480, ...list.map((o) => o.y + o.height - top + 48))
  return { top, left, width, height }
}

export interface Publishing {
  signal: AbortSignal
  report: (title: string, index: number, total: number) => void
}

async function prepare(items: Easel[], single: boolean, job?: Publishing) {
  let missing = 0
  const boards: BoardInput[] = []
  for (const [index, doc] of items.entries()) {
    job?.signal.throwIfAborted()
    job?.report(doc.title || 'Untitled Easel', index, items.length)
    const images: BoardInput['images'] = []
    for (const ref of references(doc)) {
      job?.signal.throwIfAborted()
      const picture = await request('easelPicture', { doc: doc.id, ref })
      if (picture) images.push([ref, picture])
      else missing++
    }
    const icon = await easelPNG(doc, 96)
    boards.push({ doc, icon, images })
  }
  job?.signal.throwIfAborted()
  job?.report('', items.length, items.length)
  const worker = new Worker('./easel-publisher.js', { type: 'module' })
  let abort: (() => void) | undefined
  try {
    const file = await new Promise<Uint8Array>((resolve, reject) => {
      abort = () => reject(job?.signal.reason)
      job?.signal.addEventListener('abort', abort, { once: true })
      worker.onerror = () => reject(Error('Could not prepare your Easels.'))
      worker.onmessage = (event: MessageEvent<{ file?: Uint8Array; error?: string }>) => {
        if (event.data.file) resolve(event.data.file)
        else reject(Error(event.data.error || 'Could not create the Easels export.'))
      }
      const payload: PublishRequest = { boards, single }
      worker.postMessage(
        payload,
        boards.flatMap((board) => board.images.map(([, bytes]) => bytes.buffer)),
      )
    })
    return { file, missing }
  } finally {
    if (abort) job?.signal.removeEventListener('abort', abort)
    worker.terminate()
  }
}

export async function exportWebPage(doc: Easel) {
  const { file, missing } = await prepare([doc], true)
  const saved = await request('saveFile', {
    name: (doc.title || 'Untitled Easel') + '.html',
    data: file,
  })
  if (saved && missing)
    toast('Easel exported · ' + missing + ' missing ' + (missing === 1 ? 'picture' : 'pictures'))
}

export async function exportCollection(items: Easel[], job?: Publishing) {
  if (!items.length) return
  const { file, missing } = await prepare(items, false, job)
  job?.signal.throwIfAborted()
  const saved = await request('saveFile', { name: 'Easels.zip', data: file })
  if (saved)
    toast(
      missing
        ? 'Easels exported · ' + missing + ' missing ' + (missing === 1 ? 'picture' : 'pictures')
        : 'Easels exported',
    )
}
