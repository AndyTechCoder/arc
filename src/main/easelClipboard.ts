import { clipboard, ClipboardItem, nativeImage } from 'electron'
import { elements } from '../shared/easel'
import { uid } from '../shared/workspace'
import type { Requests } from '../shared/bridge'
import type { EaselObject } from '../shared/types'
import type { WindowContext } from './windows'

// Put ordinary image or text data on the system pasteboard. A random marker
// lets another Easel in this Profile recover the browser's own editable item.
// Never interpret arbitrary pasteboard JSON as a local file or media ID.
const copied = new WeakMap<
  WindowContext['shared'],
  { marker: string; profile: string; item: EaselObject }
>()
export async function copyEaselItem(
  ctx: WindowContext,
  { doc, id, image }: Requests['copyEaselItem'][0],
) {
  const source = ctx.store.data.docs[doc]
  if (source?.type !== 'easel') return
  const item = elements(source).find((o) => o.id === id)
  if (!item) return
  const marker = uid()
  const text =
    item.kind === 'link'
      ? item.href
      : item.kind === 'text' || item.kind === 'sticky'
        ? item.text
        : item.alt
  const safe = (text || '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const html = '<span data-arc-easel="' + marker + '">' + safe + '</span>'
  const data: Record<string, Blob> = { 'text/html': new Blob([html], { type: 'text/html' }) }
  if (text) data['text/plain'] = new Blob([text], { type: 'text/plain' })
  if (image) {
    const picture = nativeImage.createFromDataURL(image)
    if (!picture.isEmpty())
      data['image/png'] = new Blob([new Uint8Array(picture.toPNG())], { type: 'image/png' })
  }
  await clipboard.write([new ClipboardItem(data)])
  copied.set(ctx.shared, { marker, profile: source.profileId, item })
}
export async function pasteEaselItem(
  ctx: WindowContext,
  id: string,
): Promise<Requests['pasteEaselItem'][1]> {
  const doc = ctx.store.data.docs[id]
  if (doc?.type !== 'easel') return {}
  const last = copied.get(ctx.shared)
  for (const entry of await clipboard.read()) {
    if (last && last.profile === doc.profileId && entry.types.includes('text/html')) {
      const html = await entry.getType('text/html')
      if (html.size < 1_000_000 && (await html.text()).includes('data-arc-easel="' + last.marker + '"'))
        return { item: last.item }
    }
    if (entry.types.includes('image/png') && ctx.options.mode !== 'incognito') {
      const image = await entry.getType('image/png')
      if (image.size > 20_000_000) throw Error('Choose an image under 20 MB.')
      return { image: new Uint8Array(await image.arrayBuffer()) }
    }
    if (entry.types.includes('text/plain'))
      return { text: (await clipboard.readText()).slice(0, 100_000) }
  }
  return {}
}
