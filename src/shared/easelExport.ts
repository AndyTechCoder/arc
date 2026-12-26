import { easelWidth, heading } from './easel'
import type { Easel, EaselObject } from './types'
import { webURL } from './urls'
import { readFormats } from './easelText'

export function references(board: Easel) {
  const refs = new Set<string>()
  for (const item of board.objects) {
    for (const ref of [item.kind === 'image' ? item.href : undefined, item.image, item.favicon])
      if (ref?.startsWith('arc-media://')) refs.add(ref)
  }
  return [...refs]
}

// The standalone viewer measures both axes as fractions of the canvas
// width. Paths are relative to the individual Easel, even inside a ZIP.
export function portableBoard(doc: Easel, images: ReadonlyMap<string, string>) {
  function picture(ref?: string, altText?: string) {
    const src = ref && images.get(ref)
    return src ? { src, altText } : undefined
  }
  function content(item: EaselObject) {
    const { kind, text } = item
    if (kind === 'text' && item.formats) {
      return {
        type: 'richText',
        text: text ?? '',
        formats: readFormats(text ?? '', item.formats),
        paragraphStyle: item.style,
        fontFamily: item.face,
        fontSize: item.fontSize,
        color: item.color,
        shade: item.shade,
      }
    }
    if (kind === 'text' || kind === 'sticky') {
      return {
        type: 'text',
        string: text ?? '',
        paragraphStyle: item.style ?? 'body',
        fontFamily: item.face ?? 'clean',
        fontSize: item.fontSize,
        color: item.color,
        shade: item.shade,
        sticky: kind === 'sticky' || undefined,
      }
    }
    if (kind === 'image') {
      const p = picture(item.href, item.alt)
      if (item.source && webURL(item.source.url)) {
        return {
          type: 'webCard',
          url: item.source.url,
          title: item.source.title,
          image: p,
          favicon: picture(item.favicon),
        }
      }
      return { type: 'image', src: p?.src, altText: item.alt }
    }
    if (kind === 'link') {
      const address = webURL(item.href ?? '')?.href
      if (item.embed?.type === 'browser')
        return {
          type: 'browser',
          url: address,
          title: item.text,
          image: picture(item.image),
          favicon: picture(item.favicon),
          description: item.description,
        }
      const movie = item.embed?.type === 'video' && webURL(item.embed.url) ? item.embed : undefined
      return {
        type: 'link',
        source: address,
        video: movie ? { url: movie.url, size: movie.size } : undefined,
        title: item.text,
        description: item.description,
        image: picture(item.image),
        favicon: picture(item.favicon),
      }
    }
    const points = item.points?.map(([x, y]) => ({
      x: x / Math.max(1, item.width),
      y: y / Math.max(1, item.height),
    }))
    return {
      type: 'shape',
      kind: kind === 'ellipse' ? 'circle' : kind === 'pen' ? 'freehand' : kind,
      color: item.shade ?? item.color,
      points: kind === 'pen' ? points : undefined,
      arrow: kind === 'arrow' && points?.length === 2 ? { start: points[0], end: points[1] } : undefined,
    }
  }
  function entry(item: EaselObject, zIndex: number) {
    return {
      frame: {
        x: item.x / easelWidth,
        y: item.y / easelWidth,
        width: item.width / easelWidth,
        height: item.height / easelWidth,
      },
      zIndex,
      role: zIndex === -1 ? 'title' : undefined,
      content: content(item),
      // Preserve the original plain-text field for local sticky note readers.
      text: item.kind === 'sticky' ? item.text : undefined,
    }
  }
  const objects = doc.objects.map(entry)
  const title = heading(doc)
  if (title) objects.push(entry(title, -1))
  return {
    title: doc.title,
    created: doc.created,
    updated: doc.updated,
    shared: doc.wasShared || undefined,
    palette: doc.palette ?? 'vibrant',
    guides: doc.guides,
    thumbnail: doc.thumbnail ? doc.objects.findIndex((o) => o.id === doc.thumbnail) : undefined,
    titleFrame: title ? undefined : null,
    objects,
  }
}
