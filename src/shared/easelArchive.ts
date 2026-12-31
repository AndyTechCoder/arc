import { unzipSync, strFromU8 } from 'fflate'
import { dict, list, string, type Dict } from './arcFormat'
import { easelWidth, defaultShade, shades, shadeColor, textFaces, textStyles, type Frame } from './easel'
import type { Easel, EaselObject, ID } from './types'
import { documentSource } from './documentLinks'
import { webURL } from './urls'
import { readFormats } from './easelText'
import { galleryMetadata, siblingLookup, type BoardMetadata } from './easelGallery'
import { videoPlayer } from './easelEmbed'

// Archives are untrusted. Import data only. No scripts, pages, local IDs,
// selectors, absolute file names, or previously authorized live sessions.
export const MAX_ARCHIVE = 128_000_000
export const MAX_JSON = 8_000_000
export const MAX_IMAGE = 20_000_000
export const MAX_FILES = 2048
export const MAX_VIEWER = MAX_JSON + 65_536
export const MAX_BOARDS = 250
export const MAX_COLLECTION_JSON = 24_000_000

export interface LooseBoard {
  name: string
  data: Uint8Array
  images?: [string, Uint8Array][]
  recovered?: boolean
  metadata?: BoardMetadata
  imageOnly?: true
}

export type EaselInput =
  (LooseBoard & { zip: boolean }) | { name: string; boards: LooseBoard[]; skipped?: number }
export interface ImportedEasels {
  documents: Easel[]
  images: Uint8Array[]
  skipped: number
  missing: number
  flattened: number
  recovered?: ID[]
  imageBoards?: ID[]
  missingByBoard?: Record<ID, number>
}
type ImportItem = EaselObject['kind']
type Asset = (value: unknown) => string | undefined
const nameFor = (v: unknown) =>
  string(v)
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .trim()
    .slice(0, 200)
const choice = <T extends string>(values: T[], v: unknown, fallback: T) =>
  values.find((x) => x === v) ?? fallback
const bounded = (v: unknown, min: number, max: number, fallback = 0) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const site = (v: unknown) => (typeof v === 'string' && v.length <= 8192 ? webURL(v)?.href : undefined)
const id = () => crypto.randomUUID()

export function imagePath(path: unknown) {
  const value = string(path)
  if (value.length > 3100) return
  const match = /^(?:\.\/)?images\/([^/]+)$/u.exec(value)
  if (!match) return
  try {
    // Arc's web viewer can escape a leaf in a URL. Never decode a path,
    // a protocol or a second layer of escapes into a file request.
    const leaf = decodeURIComponent(match[1])
    if (leaf.startsWith('.') || !/^([^\\/:%\u0000-\u001f\u007f]){1,255}$/u.test(leaf)) return
    return 'images/' + leaf
  } catch {
    return
  }
}
// A separately selected easel.json can only refer to regular files inside
// its sibling images subdirectory. Never interpret markup as a file request.
export function namedPictures(data: unknown) {
  const files = new Set<string>()
  for (const item of list(dict(data).objects)) {
    const o = dict(item),
      c = dict(o.content)
    for (const key of [o.href, o.image, o.favicon, c.src, dict(c.image).src, dict(c.favicon).src]) {
      const path = imagePath(key)
      if (path) files.add(path.normalize('NFC'))
    }
    if (files.size > MAX_FILES) throw Error('Too many pictures in this Easel.')
  }
  return files
}

function frame(value: unknown, scale = 1): Frame | undefined {
  const { x, y, width, height } = dict(value)
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height) || width < 0 || height < 0) return
  return {
    x: bounded(x * scale, 0, 100000),
    y: bounded(y * scale, 0, 100000),
    width: bounded(width * scale, 1, 24000, 1),
    height: bounded(height * scale, 1, 50000, 1),
  }
}
function textOptions(value: Dict) {
  return {
    style: choice(textStyles, value.paragraphStyle ?? value.style, 'body'),
    face: choice(textFaces, value.fontFamily ?? value.face, 'clean'),
  }
}

function points(value: Dict, kind: ImportItem, box: Frame, normalized: boolean) {
  const arrow = dict(value.arrow)
  const input = normalized && kind === 'arrow' ? [arrow.start, arrow.end] : list(value.points)
  const result: number[][] = []
  if (input.length > 80_000) throw Error('This Easel drawing contains too many points.')
  for (const point of input) {
    const [x, y] = normalized ? [dict(point).x, dict(point).y] : list(point)
    if (!finite(x) || !finite(y)) continue
    result.push([
      bounded(normalized ? x * box.width : x, 0, box.width),
      bounded(normalized ? y * box.height : y, 0, box.height),
    ])
    if (kind === 'arrow' && result.length === 2) break
  }
  if (!result.length || (kind === 'arrow' && result.length !== 2)) return
  return result
}

function itemFrom(o: Dict, asset: Asset, stats: ImportedEasels): EaselObject | undefined {
  const normalized = !!o.content && !!o.frame
  const c = normalized ? dict(o.content) : o
  const b = normalized ? frame(o.frame, easelWidth) : frame(o)
  if (!b) return
  const tag = normalized ? c.type : o.kind
  const kind = tag === 'shape' ? c.kind : tag
  const base = { ...b, id: id() }
  const color = typeof c.color === 'string' && /^#[a-f0-9]{6}$/i.test(c.color) ? c.color : undefined
  if (kind === 'text' || kind === 'sticky' || kind === 'richText') {
    const text = string(kind === 'text' && normalized ? c.string : c.text).slice(0, 100_000)
    const obj: EaselObject = {
      ...base,
      ...textOptions(c),
      kind: kind === 'sticky' || c.sticky === true ? 'sticky' : 'text',
      text,
      color: color ?? (kind === 'sticky' ? '#ffe580' : '#000000'),
    }
    if ((kind === 'richText' || (!normalized && c.formats)) && obj.kind === 'text') {
      obj.formats = readFormats(text, c.formats)
      if (obj.formats.length !== list(c.formats).length) stats.flattened++
    }
    if (kind !== 'sticky' && !color) obj.shade = 'black'
    if (shades.some((key) => key === c.shade)) obj.shade = choice(shades, c.shade, 'black')
    if (finite(c.fontSize)) obj.fontSize = bounded(c.fontSize, 5, 160, 15)
    return obj
  }
  if (
    kind === 'rectangle' ||
    kind === 'circle' ||
    kind === 'ellipse' ||
    kind === 'freehand' ||
    kind === 'pen' ||
    kind === 'arrow'
  ) {
    const shape = kind === 'circle' ? 'ellipse' : kind === 'freehand' ? 'pen' : kind
    const shade = choice(shades, c.shade ?? c.color, defaultShade(shape))
    const obj: EaselObject = {
      ...base,
      kind: shape,
      shade: color && c.shade === undefined ? undefined : shade,
      color: color ?? shadeColor(shade),
    }
    if (shape === 'pen' || shape === 'arrow') {
      obj.points = points(c, shape, b, normalized)
      if (!obj.points) return
    }
    return obj
  }
  if (kind === 'image' || kind === 'webCard') {
    const image = kind === 'webCard' ? dict(c.image) : c
    const href = asset(normalized ? image.src : c.href)
    const url = site(normalized ? c.url : dict(c.source).url)
    const title = nameFor(normalized ? c.title : dict(c.source).title)
    const favicon = asset(normalized ? dict(c.favicon).src : c.favicon)
    const alt = string(image.altText ?? c.alt).slice(0, 1000) || undefined
    if (!href && url && kind === 'webCard')
      return { ...base, kind: 'link', href: url, text: title || url, favicon, color: '#3139fb' }
    return {
      ...base,
      kind: 'image',
      href,
      alt,
      color: '#ffffff',
      favicon,
      source: url ? { url, title } : undefined,
    }
  }
  if (kind === 'link' || kind === 'browser') {
    const href = site(
      normalized ? (kind === 'browser' ? c.url : (c.source ?? c.url ?? dict(c.video).url)) : c.href,
    )
    if (!href) return
    const text = string(normalized ? c.title : c.text).slice(0, 512) || href
    const image = asset(normalized ? dict(c.image).src : c.image)
    const favicon = asset(normalized ? dict(c.favicon).src : c.favicon)
    const description = string(c.description).slice(0, 1024) || undefined
    let embed: EaselObject['embed']
    const details = dict(normalized ? c.video : c.embed)
    if (kind === 'browser' || (!normalized && details.type === 'browser')) embed = { type: 'browser' }
    else if (normalized ? c.video : details.type === 'video') {
      const url = site(details.url)
      if (url) {
        const { width, height } = dict(details.size)
        const valid = (n: unknown): n is number => finite(n) && n > 0 && n <= 32768
        const size = valid(width) && valid(height) ? { width, height } : undefined
        embed = { type: 'video', url, size }
      }
      if (!url || !videoPlayer(url)) stats.flattened++
    }
    return { ...base, kind: 'link', text, href, image, favicon, description, embed, color: '#3139fb' }
  }
  return
}

function parseDocument(
  data: unknown,
  fallback: string,
  profileId: ID,
  asset: Asset,
  stats: ImportedEasels,
) {
  const d = dict(data)
  if (!Array.isArray(d.objects)) return
  if (d.objects.length > 5000) throw Error('This Easel contains more than 5,000 objects.')
  const title = nameFor(d.title) || nameFor(d.name) || nameFor(fallback) || 'Untitled Easel'
  const original = d.objects.some((o) => dict(o).content !== undefined)
  const doc: Easel = {
    type: 'easel',
    id: id(),
    title,
    profileId,
    created: finite(d.created) && d.created > 0 && d.created <= Date.now() ? d.created : undefined,
    wasShared: d.shared === true || undefined,
    updated: bounded(d.updated, 0, Date.now(), Date.now()),
    palette: d.palette === 'chill' || (original && d.palette !== 'vibrant') ? 'chill' : 'vibrant',
    objects: [],
  }
  const source = documentSource(d.easelID ?? d.easelId ?? d.id)
  if (source) doc.arcSource = source
  if (d.guides === false) doc.guides = false
  const heading = frame(d.titleFrame)
  if (d.titleFrame === null || original) doc.titleFrame = null
  if (heading) doc.titleFrame = { ...heading, ...textOptions(dict(d.titleFrame)) }
  const ordered = d.objects
    .map((item, index) => ({
      value: dict(item),
      index,
      z: bounded(dict(item).zIndex, -1e8, 1e8, index),
    }))
    .sort((a, b) => a.z - b.z)
  for (const { value, index } of ordered) {
    const item = itemFrom(value, asset, stats)
    if (!item) {
      stats.skipped++
      continue
    }
    if (
      original &&
      !doc.titleFrame &&
      item.kind === 'text' &&
      !item.formats &&
      item.text === title &&
      (value.role === 'title' || (item.style !== 'body' && d.titleFrame !== null))
    ) {
      const { x, y, width, height, face, style } = item
      doc.titleFrame = { x, y, width, height, style, face }
      continue
    }
    if (
      item.kind === 'image' &&
      (d.thumbnail === index || (typeof d.thumbnail === 'string' && d.thumbnail === value.id))
    )
      doc.thumbnail = item.id
    doc.objects.push(item)
  }
  if (ordered.length && !doc.objects.length && !doc.titleFrame) return
  return doc
}

// Arc 1.178.2's EaselExportViewer.html includes a second copy of the
// document. Read only the non-executable JSON element. Never instantiate
// a DOM, interpret JS or CSS, or fetch anything named in the markup.
function viewerData(html: string, id: 'easel-data' | 'easel-pictures') {
  // Match exactly the two inert attributes, in either serialization
  // order. Extra attributes, duplicate blocks and executable types are
  // ineligible. Only the text between the tags ever reaches JSON.parse.
  const key = 'id\\s*=\\s*(?:"' + id + '"|\'' + id + "')"
  const type = 'type\\s*=\\s*(?:"application/json"|\'application/json\')'
  const pattern = new RegExp(
    '<script\\s+(?:' + key + '\\s+' + type + '|' + type + '\\s+' + key + ')\\s*>',
    'g',
  )
  if (!pattern.exec(html)) return
  const start = pattern.lastIndex
  if (pattern.exec(html)) return
  const end = html.indexOf('</script>', start)
  if (end < 0) return
  const text = html.slice(start, end).trim()
  if (!text.startsWith('{') || !text.endsWith('}')) return
  return text
}

// Single-page exports contain a separate, inert map of the local PNGs.
// Only decode images the validated document actually uses. A standalone
// export must never resolve a missing image against a neighboring folder.
export function bundledPictures(body: string, names: Set<string>) {
  const selected: [string, Uint8Array][] = []
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    return selected
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return selected
  if (names.size >= MAX_FILES) throw Error('Too many pictures in this Easel.')
  const members: string[] = []
  let count = 0
  for (const key in raw) {
    if (!Object.hasOwn(raw, key)) continue
    if (++count > MAX_FILES) throw Error('Too many pictures in this Easel.')
    if (imagePath(key) === key) members.push(key)
  }
  const lookup = siblingLookup(members)
  for (const name of names) {
    const key = lookup(name)
    if (!key) continue
    const encoded = (raw as Record<string, unknown>)[key]
    if (
      typeof encoded !== 'string' ||
      encoded.length > 4 * Math.ceil(MAX_IMAGE / 3) ||
      encoded.length % 4 !== 0 ||
      !encoded.startsWith('iVBORw0KGgo') ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded)
    )
      continue
    // Chromium and newer Node runtimes decode directly into the typed
    // array. Node 24, used by the command-line importer tests, has atob.
    let bytes: Uint8Array
    if (typeof Uint8Array.fromBase64 === 'function') bytes = Uint8Array.fromBase64(encoded)
    else {
      const binary = atob(encoded)
      bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    }
    if (bytes.length <= MAX_IMAGE && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v))
      selected.push([name, bytes])
  }
  return selected
}

// A broken picture map is still a self-contained export. Missing or
// ambiguous entries should leave placeholders, never borrow nearby art.
export function pictureBundle(html: string) {
  return html.includes('<script id="easel-pictures"') || html.includes(' data-picture="')
    ? (viewerData(html, 'easel-pictures') ?? '')
    : undefined
}

export function embeddedEasel(bytes: Uint8Array | string) {
  if (bytes.length > MAX_ARCHIVE) return
  const text = viewerData(typeof bytes === 'string' ? bytes : strFromU8(bytes), 'easel-data')
  if (!text || text.length > MAX_JSON) return
  const data = new TextEncoder().encode(text)
  return readableEasel(data) ? data : undefined
}

export function readableEasel(data: Uint8Array | undefined) {
  if (!data || data.byteLength > MAX_JSON) return false
  try {
    return Array.isArray(JSON.parse(strFromU8(data).replace(/^\uFEFF/, ''))?.objects)
  } catch {
    return false
  }
}

// Image exports have no original layer geometry. Center the normalized
// picture without upscaling small boards or adding a second title.
export function fitBoardImage(board: Easel, width: number, height: number) {
  const item = board.objects[0]
  if (
    board.objects.length !== 1 ||
    item?.kind !== 'image' ||
    !item.href ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1
  )
    throw Error('This Easel image could not be opened.')
  const scale = Math.min(1, (easelWidth - 100) / width, 1800 / height)
  item.width = Math.max(1, width * scale)
  item.height = Math.max(1, height * scale)
  item.x = (easelWidth - item.width) / 2
  item.y = 50
}

function files(input: EaselInput) {
  const recovered = new Set<string>()
  const imageBoards = new Set<string>()
  const labels = new Map<string, BoardMetadata>()
  const bundles = new Map<string, string>()
  if ('boards' in input || !input.zip) {
    const boards = 'boards' in input ? input.boards : [input]
    const entries = new Map<string, Uint8Array>()
    let size = 0
    if (boards.length > MAX_BOARDS) throw Error('Choose a smaller collection of Easels.')
    for (const [i, board] of boards.entries()) {
      if (board.data.byteLength > MAX_JSON) throw Error('Easel JSON is larger than 8 MB.')
      const root = i + '/' + board.name.replace(/[\\/]/g, '-').replace(/\.(?:json|html?)$/i, '') + '/'
      const name = root + 'easel.json'
      entries.set(name, board.data)
      if (board.recovered) recovered.add(name)
      if (board.imageOnly) imageBoards.add(name)
      if (board.metadata) labels.set(name, board.metadata)
      size += board.data.byteLength
      for (const [key, image] of board.images ?? []) {
        if (imagePath(key) !== key || image.byteLength > MAX_IMAGE) continue
        size += image.byteLength
        entries.set(root + key, image)
      }
      if (size > MAX_ARCHIVE || entries.size > MAX_FILES)
        throw Error('Choose a smaller collection of Easels.')
    }
    return { entries, recovered, labels, bundles, imageBoards }
  }
  if (input.data.byteLength > MAX_ARCHIVE) throw Error('Choose an Easel archive smaller than 128 MB.')
  const viewers = new Map<string, string>()
  const pages = new Set<string>()
  const boards = new Map<string, string>()
  let decoded = 0,
    count = 0
  const members = new Set<string>()
  const data = unzipSync(input.data, {
    filter({ name, originalSize, size, compression }) {
      if (
        name.startsWith('/') ||
        name.includes('\\') ||
        name.includes('\0') ||
        name.length > 1024 ||
        name
          .split('/')
          .some(
            (part) =>
              !part ||
              part === '.' ||
              part === '..' ||
              part === '__MACOSX' ||
              part === '__proto__' ||
              part === 'constructor' ||
              part === 'prototype',
          )
      )
        return false
      const dir = name.slice(0, name.lastIndexOf('/') + 1)
      if (/(?:^|\/)index\.html$/i.test(name)) {
        if (viewers.has(dir)) throw Error('Duplicate viewers in this Easel archive.')
        viewers.set(dir, name)
        if (viewers.size + pages.size > MAX_FILES) throw Error('Too many files in this Easel archive.')
        return false
      }
      // Finder can compress several individual Web Page exports together.
      // Only a page carrying both of our JSON blocks can add a board here.
      if (/\.html?$/i.test(name) && !/(?:^|\/)(?:images\/|\.)/.test(name)) {
        if (pages.has(name)) throw Error('Duplicate viewers in this Easel archive.')
        pages.add(name)
        if (viewers.size + pages.size > MAX_FILES) throw Error('Too many files in this Easel archive.')
        return false
      }
      const json = /(?:^|\/)easel\.json$/i.test(name)
      if (json) {
        if (boards.has(dir)) throw Error('Duplicate entries in this Easel archive.')
        boards.set(dir, name)
      }
      if (!json && !/(?:^|\/)images\/[^/]+$/.test(name)) return false
      if (members.has(name)) throw Error('Duplicate entries in this Easel archive.')
      members.add(name)
      if (compression !== 0 && compression !== 8) throw Error('Unsupported ZIP compression.')
      const bytes = Math.max(originalSize, size)
      decoded += bytes
      if (++count > MAX_FILES || decoded > MAX_ARCHIVE || bytes > (json ? MAX_JSON : MAX_IMAGE))
        throw Error('Easel archive is too large. Choose a smaller collection or a single Easel.')
      return true
    },
  })
  const entries = new Map(Object.entries(data))
  // Skip the typically much larger HTML copies when ordinary JSON is
  // intact. A collection's own index has no easel-data block.
  const needed = new Map<string, string>()
  for (const [dir, viewer] of viewers) {
    const key = boards.get(dir) ?? dir + 'easel.json'
    if (!readableEasel(entries.get(key))) needed.set(viewer, key)
  }
  if (needed.size || pages.size) {
    const folderFor = siblingLookup([...boards.keys(), ...viewers.keys()])
    const copies = unzipSync(input.data, {
      filter({ name, originalSize, size, compression }) {
        if (!needed.has(name) && !pages.has(name)) return false
        const bytes = Math.max(originalSize, size)
        // Standalone pages also carry base64 artwork. Charge the whole
        // page to the archive, then bound its JSON and each PNG separately.
        if (bytes > MAX_ARCHIVE || (compression !== 0 && compression !== 8)) return false
        decoded += bytes
        if (++count > MAX_FILES || decoded > MAX_ARCHIVE)
          throw Error('Choose a smaller collection of Easels.')
        return true
      },
    })
    for (const [viewer, markup] of Object.entries(copies)) {
      const raw = strFromU8(markup)
      const bundle = pictureBundle(raw)
      const page = pages.has(viewer)
      if (page && !raw.includes('<script id="easel-pictures"')) continue
      if (bundle === undefined && markup.byteLength > MAX_VIEWER) continue
      const body = embeddedEasel(raw)
      if (!body) {
        if (page) continue
        const base = viewer.slice(0, viewer.lastIndexOf('/') + 1)
        for (const [folder, metadata] of galleryMetadata(raw)) {
          const dir = folderFor(base + folder + '/')
          if (!dir) continue
          const file = boards.get(dir) ?? dir + 'easel.json'
          labels.set(file, metadata)
        }
        continue
      }
      const key = needed.get(viewer) ?? viewer
      if (bundle !== undefined) bundles.set(key, bundle)
      entries.set(key, body)
      recovered.add(key)
    }
  }
  return { entries, recovered, labels, bundles, imageBoards }
}
export function readCollection(input: EaselInput, profileId: ID): ImportedEasels {
  const { entries, recovered, labels, bundles, imageBoards } = files(input)
  const pictureFor = siblingLookup(entries.keys())
  const stats: ImportedEasels = {
    documents: [],
    images: [],
    missing: 0,
    skipped: 'boards' in input ? (input.skipped ?? 0) : 0,
    flattened: 0,
  }
  let count = entries.size
  let total = 0,
    jsonBytes = 0
  for (const [name, bytes] of entries) {
    const bundle = bundles.get(name)
    const manifest = /(?:^|\/)easel\.json$/i.test(name)
    if (!manifest && bundle === undefined) continue
    jsonBytes += bytes.byteLength
    if (jsonBytes > MAX_COLLECTION_JSON || stats.documents.length >= MAX_BOARDS)
      throw Error('Choose a smaller collection of Easels.')
    const dir = name.slice(0, name.lastIndexOf('/') + 1)
    let raw: unknown
    try {
      raw = JSON.parse(strFromU8(bytes).replace(/^\uFEFF/, ''))
    } catch {
      stats.skipped++
      continue
    }
    const pictures =
      bundle === undefined ? undefined : new Map(bundledPictures(bundle, namedPictures(raw)))
    count += pictures?.size ?? 0
    if (count > MAX_FILES) throw Error('Choose a smaller collection of Easels.')
    // Deduplicate repeated references inside a board only. Two HTML
    // exports in one folder may use the same name for unrelated images.
    const seen = new Map<string, string>()
    const asset = (value: unknown) => {
      if (!value) return
      const relative = imagePath(value)
      const path = relative && (pictures ? relative.normalize('NFC') : pictureFor(dir + relative))
      const data = path ? (pictures ?? entries).get(path) : undefined
      if (!path || !data || !data.byteLength || data.byteLength > MAX_IMAGE) {
        stats.missing++
        return
      }
      let key = seen.get(path)
      if (!key) {
        key = 'picture:' + stats.images.length
        seen.set(path, key)
        stats.images.push(data)
      }
      return key
    }
    const fallback = manifest
      ? (dir.split('/').at(-2) ?? input.name.replace(/\.(?:zip|json)$/i, ''))
      : name.slice(dir.length).replace(/\.html?$/i, '')
    const meta = labels.get(name)
    if (meta) raw = { ...meta, ...dict(raw) }
    const prior = stats.missing
    const doc = parseDocument(raw, fallback, profileId, asset, stats)
    if (!doc) {
      stats.skipped++
      continue
    }
    total += doc.objects.length
    if (total > 20_000) throw Error('Choose a smaller collection of Easels.')
    if (stats.missing > prior) (stats.missingByBoard ??= {})[doc.id] = stats.missing - prior
    if (recovered.has(name)) (stats.recovered ??= []).push(doc.id)
    if (imageBoards.has(name)) (stats.imageBoards ??= []).push(doc.id)
    stats.documents.push(doc)
  }
  if (!stats.documents.length)
    throw Error('No readable Easels were found. Choose an Easels export or an individual board.')
  return stats
}
