import { Parser } from 'htmlparser2'
import { webURL } from './urls'

export type CardImage = { data: Uint8Array; type: string }
export interface CardPreview {
  title?: string
  description?: string
  image?: CardImage
  favicon?: CardImage
}
export interface CardLinks {
  title?: string
  description?: string
  image?: string
  favicon?: string
}
function clean(value: string | undefined, limit: number) {
  return (
    value
      ?.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\s]+/gu, ' ')
      .trim()
      .slice(0, limit) || undefined
  )
}

// Only retrieve artwork from the address the person chose. A page cannot
// turn a link preview into a series of requests to unrelated sites.
function artwork(address: URL, value: string | undefined, base: URL) {
  if (!value?.trim() || value.length > 8192) return
  const url = URL.parse(value, base)
  if (!url || !webURL(url.href) || url.origin !== address.origin) return
  url.hash = ''
  return url.href
}
export function linkMetadata(address: URL, html: string): CardLinks {
  const tags = new Map<string, string>()
  const icons: string[] = []
  let title = ''
  let inTitle = false
  let base = address
  let foundBase = false
  const parser = new Parser({
    onopentag(name, attrs) {
      if (name === 'body') {
        parser.pause()
        return
      }
      if (name === 'title' && !title) inTitle = true
      if (name === 'base' && attrs.href && !foundBase) {
        const url = URL.parse(attrs.href, address)
        if (url && webURL(url.href)) base = url
        foundBase = true
      }
      if (name === 'link' && attrs.href && icons.length < 32) {
        const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/)
        if (rel.includes('icon') || rel.includes('apple-touch-icon')) icons.push(attrs.href)
      }
      if (name !== 'meta' || !attrs.content?.trim()) return
      const key = (attrs.property || attrs.name || '').toLowerCase().trim()
      if (
        !/^(?:(?:og:|twitter:)(?:title|description|image(?::(?:secure_url|url|src))?)|description)$/.test(
          key,
        )
      )
        return
      if (!tags.has(key)) tags.set(key, attrs.content)
    },
    ontext(value) {
      if (inTitle && title.length < 2048) title += value.slice(0, 2048)
    },
    onclosetag(name) {
      if (name === 'title') inTitle = false
      if (name === 'head') parser.pause()
    },
  })
  parser.end(html.slice(0, 768 * 1024))
  const first = (keys: string[]) => keys.map((v) => tags.get(v)).find(Boolean)
  const image = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']
    .map((key) => artwork(address, tags.get(key), base))
    .find(Boolean)
  return {
    title: clean(first(['og:title', 'twitter:title']) ?? title, 512),
    description: clean(first(['og:description', 'twitter:description', 'description']), 1024),
    image,
    favicon: icons.map((src) => artwork(address, src, base)).find(Boolean),
  }
}

// Read decoded bytes incrementally. Content-Length can be absent, compressed
// or wrong. An incomplete image must never be passed to the decoder.
export async function limitedBody(response: Response, max: number, partial = false) {
  if (!response.ok || !response.body) return
  const stream = response.body.getReader()
  try {
    const chunks: Uint8Array[] = []
    let size = 0
    if (!partial && Number(response.headers.get('content-length')) > max) return
    for (;;) {
      const part = await stream.read()
      if (part.done) break
      if (part.value.byteLength + size > max) {
        if (!partial) return
        chunks.push(part.value.subarray(0, max - size))
        size = max
        break
      }
      chunks.push(part.value)
      size += part.value.byteLength
      if (partial && size === max) break
    }
    if (!size) return
    const result = new Uint8Array(size)
    let i = 0
    for (const chunk of chunks) {
      result.set(chunk, i)
      i += chunk.byteLength
    }
    return result
  } finally {
    void stream.cancel().catch(() => {})
  }
}
