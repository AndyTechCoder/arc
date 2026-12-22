import { parseDocument, DomUtils } from 'htmlparser2'
import { type ArchivePart, maxArchive, maxResources } from './archiveMime'
import { webURL } from '../shared/urls'

export interface ArchiveAsset {
  type: string
  data: Uint8Array
}

const permitted =
  /^(?:image\/(?:png|jpeg|webp|gif|bmp|avif|x-icon|vnd\.microsoft\.icon|svg\+xml)|font\/(?:woff2?|ttf|otf)|application\/(?:font-woff|vnd\.ms-fontobject|x-font-(?:woff|ttf))|video\/(?:mp4|webm|ogg|quicktime)|audio\/(?:mpeg|ogg|aac|wav|webm|mp4|flac))$/
const dropped = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'meta',
  'portal',
  'fencedframe',
])
const removeAttribute =
  /^(?:ping|target|action|formaction|download|srcdoc|integrity|nonce|autofocus|crossorigin|attributionsrc|manifest|autoplay|on.*)$/
const targets = new Set(['src', 'poster', 'background', 'href', 'xlink:href'])
const text = (part: ArchivePart) => {
  if (part.data.byteLength > 20 * 1024 * 1024) throw Error('Archive markup is too large')
  try {
    return new TextDecoder(part.charset || 'utf-8').decode(part.data)
  } catch {
    return new TextDecoder().decode(part.data)
  }
}

function localResource(raw: string, context: string) {
  const url = URL.parse(raw, context)
  if (
    !url ||
    url.username ||
    url.password ||
    !['https:', 'http:', 'cid:', 'arc-file:'].includes(url.protocol)
  )
    return
  if (url.protocol === 'arc-file:') {
    try {
      url.pathname = url.pathname
        .split('/')
        .map((component) => encodeURIComponent(decodeURIComponent(component)))
        .join('/')
    } catch {
      return
    }
  }
  return url
}

export function prepareArchive(parts: ArchivePart[], root: string) {
  if (!parts.length || parts.length > maxResources || parts[0].type !== 'text/html')
    throw Error('Missing webpage')
  const locations = new Map<string, number>()
  for (const [index, part] of parts.entries()) {
    if (index && !permitted.test(part.type) && part.type !== 'text/css') continue
    for (const ref of [part.url, part.cid && 'cid:' + part.cid]) {
      if (!ref) continue
      const refURL = localResource(ref, parts[0].url)
      if (!refURL) continue
      refURL.hash = ''
      if (!locations.has(refURL.href)) locations.set(refURL.href, index)
    }
  }
  let remaining = maxArchive
  function encode(type: string, bytes: Uint8Array): ArchiveAsset {
    remaining -= bytes.byteLength
    if (remaining < 0) throw Error('Archive resources exceed the display limit')
    return { type, data: Uint8Array.from(bytes) }
  }
  // Point every image, font and stylesheet at a numbered, memory-only
  // response in this document's partition. The original host receives
  // no requests. Only an ordinary link may retain a web destination.
  return parts.map((part, index) => {
    const html = index === 0
    if (!html && permitted.test(part.type)) return encode(part.type, part.data)
    if (!html && part.type !== 'text/css') return null
    const base = part.url || parts[0].url
    function asset(raw: string) {
      const value = raw.trim()
      if (!value) return ''
      if (value.startsWith('#') || /^data:(?:image|font|audio|video)\//i.test(value)) return value
      const url = localResource(value, base)
      if (!url) return ''
      const suffix = url.hash
      url.hash = ''
      const id = locations.get(url.href)
      return id ? root + id + suffix : ''
    }
    function style(css: string) {
      return css.replace(
        /url\((?:"([^"\n\r]*)"|'([^'\n\r]*)'|([^()]*))\)|@import\s+(?:"([^"\n\r]+)"|'([^'\n\r]+)')/gi,
        (
          raw: string,
          double: string,
          single: string,
          bare: string,
          import1: string,
          import2: string,
        ) => {
          const path = (double ?? single ?? bare ?? import1 ?? import2)
            .trim()
            .replace(/^(['"])(.*)\1$/, '$2')
          const target = (asset(path) || 'data:,').replace(/["\\\n\r]/g, (c) => encodeURIComponent(c))
          return (raw.startsWith('@') ? '@import ' : '') + 'url("' + target + '")'
        },
      )
    }
    if (!html) return encode('text/css; charset=utf-8', Buffer.from(style(text(part))))
    const parsed = parseDocument(text(part))
    function clean(nodes: typeof parsed.children, depth: number): void {
      if (depth > 320) throw Error('Web archive is too deeply nested')
      let keep = 0
      for (const node of nodes) {
        if ('attribs' in node) {
          const { name, attribs } = node
          if (dropped.has(name) || (name === 'link' && attribs.rel?.toLowerCase() !== 'stylesheet'))
            continue
          for (const [key, original] of Object.entries(attribs)) {
            if (removeAttribute.test(key)) {
              delete attribs[key]
              continue
            }
            if (key === 'style') {
              attribs[key] = style(original)
              continue
            }
            if (key === 'srcset' || key === 'imagesrcset') {
              // Prefer the captured image if multiple display densities
              // were present but only one resource was saved.
              const options = original
                .split(',')
                .map((s) => s.trim().split(/\s+/))
                .map(([url, descriptor]) => [asset(url), descriptor])
                .filter(([url]) => url)
              if (options.length)
                attribs[key] = options.map(([url, size]) => (size ? url + ' ' + size : url)).join(', ')
              else delete attribs[key]
              continue
            }
            if (!targets.has(key)) continue
            if ((name === 'a' || name === 'area') && key === 'href') {
              if (original.startsWith('#')) continue
              const address = URL.parse(original, base)
              if (address?.hash && address.href.split('#')[0] === base.split('#')[0])
                attribs[key] = address.hash
              else if (address && webURL(address.href)) attribs[key] = address.href
              else delete attribs[key]
              continue
            }
            const target = asset(original)
            if (target) attribs[key] = target
            else delete attribs[key]
          }
          if (name === 'style') {
            for (const child of node.children) if (child.type === 'text') child.data = style(child.data)
          } else clean(node.children, depth + 1)
        }
        nodes[keep++] = node
      }
      nodes.length = keep
    }
    clean(parsed.children, 0)
    return encode(
      'text/html; charset=utf-8',
      Buffer.from(DomUtils.getOuterHTML(parsed, { encodeEntities: 'utf8' })),
    )
  })
}
