import { useRef } from 'react'
import type { CardImage } from '../../shared/linkMetadata'
import { elements, headingId, textMetrics } from '../../shared/easel'
import type { Easel, EaselObject, ID, Workspace } from '../../shared/types'
import { get, patchWorkspace, request, toast } from '../store'
import { loadImage, illustrations, drawEasel } from './easelDrawing'
import { bounds, exportWebPage } from './publish'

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
  // Link metadata is part of the insertion. Apply it to the matching item
  // in saved steps too, without replacing coordinates or adding an undo step.
  async function previewLink(key: ID) {
    const preview = await request('easelLink', { doc: id, id: key })
    const hasLink = (board: Easel | undefined) =>
      board?.objects.some((o) => o.id === key && o.kind === 'link')
    if (!hasLink(latest())) return
    const picture = async (image: CardImage | undefined, max: number) => {
      if (!image) return
      const file = new File([new Uint8Array(image.data)], 'Card image', { type: image.type })
      return storePicture(file, max)
    }
    const [image, favicon] = await Promise.all([
      picture(preview.image, 1000).catch(() => undefined),
      picture(preview.favicon, 96).catch(() => undefined),
    ])
    if (!preview.title && !preview.description && !image && !favicon) return
    const decorate = (item: EaselObject): EaselObject => ({
      ...item,
      text: preview.title || item.text,
      description: preview.description,
      image,
      favicon,
    })
    const apply = (board: Easel) =>
      hasLink(board)
        ? { ...board, objects: board.objects.map((o) => (o.id === key ? decorate(o) : o)) }
        : board
    undo.current = undo.current.map(apply)
    redo.current = redo.current.map(apply)
    patchWorkspace((data) => {
      const board = data.docs[id]
      if (board?.type !== 'easel') return
      const item = board.objects.find((o) => o.id === key && o.kind === 'link')
      if (item) Object.assign(item, decorate(item))
    })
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
    previewLink,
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

export async function easelPNG(doc: Easel, max = 8192, signal?: AbortSignal) {
  const { left, top, width, height } = bounds(doc)
  const ratio = Math.min(2, max / width, max / height, Math.sqrt(25_000_000 / (width * height)))
  // Library previews and exports can run before this Easel has ever
  // appeared in a tab. Request its fonts before measuring the first row.
  const fonts = new Set(
    elements(doc)
      .filter((item) => item.kind === 'text' || item.kind === 'sticky')
      .map((item) => textMetrics(item).css),
  )
  const [images] = await Promise.all([
    illustrations(doc),
    Promise.allSettled([...fonts].map((font) => document.fonts.load(font))),
  ])
  // Scrolling can retire the tile while its images are decoding.
  signal?.throwIfAborted()
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.ceil(width * ratio))
  canvas.height = Math.max(1, Math.ceil(height * ratio))
  try {
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fefdfe'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.scale(ratio, ratio)
    ctx.translate(-left, -top)
    drawEasel(ctx, doc, images)
    return canvas.toDataURL('image/png')
  } finally {
    canvas.width = 0
  }
}
export async function exportEasel(doc: Easel, html = false) {
  if (html) return exportWebPage(doc)
  const url = await easelPNG(doc)
  const name = doc.title || 'Untitled Easel'
  await request('saveFile', {
    name: name + '.png',
    data: Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0)),
  })
}
export async function importImage(file: File) {
  return imageInfo(await storePicture(file, 3200))
}
export async function pictureCanvas<T extends HTMLCanvasElement | OffscreenCanvas>(
  file: File,
  max: number,
  canvas: T,
) {
  if (file.size > 20_000_000) throw Error('Choose an image under 20 MB.')
  const image = await createImageBitmap(file)
  try {
    const ratio = Math.min(1, max / image.width, max / image.height)
    canvas.width = Math.max(1, Math.round(image.width * ratio))
    canvas.height = Math.max(1, Math.round(image.height * ratio))
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  } finally {
    image.close()
  }
  return canvas
}
export async function storePicture(file: File, max: number) {
  return (await storePictureWithSize(file, max)).href
}
export async function storePictureWithSize(file: File, max: number) {
  const canvas = await pictureCanvas(file, max, document.createElement('canvas'))
  try {
    const id = await request('capture', {
      image: canvas.toDataURL(),
      copy: false,
      store: true,
      name: file.name || 'Picture',
    })
    return { href: 'arc-media://' + id, width: canvas.width, height: canvas.height }
  } finally {
    canvas.width = 0
  }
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
