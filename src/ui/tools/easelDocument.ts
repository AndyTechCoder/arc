import { useRef } from 'react'
import { elements, headingId } from '../../shared/easel'
import type { Easel, EaselObject, ID, Workspace } from '../../shared/types'
import { get, patchWorkspace, request, toast } from '../store'
import { loadImage, illustrations, drawEasel } from './easelDrawing'
import { bounds, webpage } from './publish'

export function rename(data: Workspace, id: ID, name: string) {
  const doc = data.docs[id]
  if (!doc) return
  doc.title = name.slice(0, 200)
  doc.updated = Date.now()
  const url = 'arc://' + doc.type + '/' + id
  for (const item of Object.values(data.items)) {
    if (item.kind !== 'tab') continue
    for (const page of item.pages)
      if (page.url === url) {
        page.title = doc.title
        if (page.home) page.home.title = doc.title
      }
  }
}

export function updateObject(doc: Easel, item: EaselObject) {
  if (item.id === headingId) {
    const { x, y, width, height, face, style } = item
    doc.titleFrame = { x, y, width, height, face, style }
    doc.title = (item.text ?? '').slice(0, 200)
    return
  }
  const index = doc.objects.findIndex((o) => o.id === item.id)
  if (index === -1) doc.objects.push(item)
  else doc.objects[index] = item
}

export function useEaselHistory(id: ID) {
  const undo = useRef<Easel[]>([])
  const redo = useRef<Easel[]>([])
  const typing = useRef<ID | null>(null)
  function latest() {
    const doc = get().data.docs[id]
    return doc?.type === 'easel' ? doc : undefined
  }
  function save(edit: (d: Easel) => void, typingId?: ID) {
    const before = latest()
    if (!before) return
    if (!typingId || typing.current !== typingId) {
      undo.current.push(before)
      if (undo.current.length > 75) undo.current.shift()
    }
    typing.current = typingId ?? null
    redo.current = []
    patchWorkspace((data) => {
      const doc = data.docs[id]
      if (doc?.type !== 'easel') return
      edit(doc)
      if (doc.title !== before.title) rename(data, id, doc.title)
      doc.updated = Date.now()
    })
  }
  function put(item: EaselObject, writing = false) {
    save((d) => updateObject(d, item), writing ? item.id : undefined)
  }
  function remove(key: ID, writing = false) {
    const previous = latest()
    if (!previous || !elements(previous).some((o) => o.id === key)) return
    save(
      (d) => {
        if (key === headingId) d.titleFrame = null
        else d.objects = d.objects.filter((o) => o.id !== key)
        if (d.thumbnail === key) delete d.thumbnail
      },
      writing ? key : undefined,
    )
  }
  function revert(forward = false) {
    const current = latest()
    if (!current) return
    const history = forward ? redo : undo
    const previous = history.current.pop()
    if (!previous) return
    typing.current = null
    ;(forward ? undo : redo).current.push(current)
    patchWorkspace((data) => {
      data.docs[id] = { ...previous, updated: Date.now() }
      if (current.title !== previous.title) rename(data, id, previous.title)
    })
  }
  return {
    latest,
    save,
    put,
    remove,
    revert,
    endTyping: () => {
      typing.current = null
    },
    canUndo: undo.current.length > 0,
    canRedo: redo.current.length > 0,
  }
}

export async function easelPNG(doc: Easel, max = 8192) {
  const { left, top, width, height } = bounds(doc)
  const ratio = Math.min(2, max / width, max / height, Math.sqrt(25_000_000 / (width * height)))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width * ratio))
  canvas.height = Math.max(1, Math.ceil(height * ratio))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fefdfe'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const images = await illustrations(doc)
  await document.fonts.ready
  ctx.scale(ratio, ratio)
  ctx.translate(-left, -top)
  drawEasel(ctx, doc, images)
  return canvas.toDataURL('image/png')
}
export async function exportEasel(doc: Easel, html = false) {
  const url = await easelPNG(doc)
  const name = doc.title || 'Untitled Easel'
  if (html) await request('saveFile', { name: name + '.html', data: webpage(doc, url) })
  else
    await request('saveFile', {
      name: name + '.png',
      data: Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0)),
    })
}
export async function importImage(file: File) {
  if (file.size > 20_000_000) throw Error('Choose an image under 20 MB.')
  const image = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  try {
    const ratio = Math.min(1, 3200 / image.width, 3200 / image.height)
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    image.close()
  }
  const id = await request('capture', {
    image: canvas.toDataURL(),
    copy: false,
    store: true,
    name: file.name || 'Picture',
  })
  return imageInfo('arc-media://' + id)
}
export async function imageInfo(href: string) {
  const asset = await loadImage(href)
  const width = Math.min(480, asset.naturalWidth, (720 * asset.naturalWidth) / asset.naturalHeight)
  return { href, width, height: (width * asset.naturalHeight) / asset.naturalWidth }
}
export async function shareEasel(doc: Easel, action: string, point?: { x: number; y: number }) {
  if (action === 'html' || action === 'png') return exportEasel(doc, action === 'html')
  if (action === 'copy' || action === 'share') {
    const image = await easelPNG(doc)
    if (action === 'share' && point) return request('shareCapture', { image, point })
    await request('capture', { image, copy: true, store: false, name: doc.title })
    toast('Easel copied')
  }
}
