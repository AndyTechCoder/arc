import { dict, list, pairs, string, unwrap, type Dict } from '../../shared/arcFormat'
import { documentSource } from '../../shared/documentLinks'
import { readFormats, maximumRanges } from '../../shared/easelText'
import type { EaselFormat } from '../../shared/types'
import { webURL } from '../../shared/webURL'
import { arcMillis } from './layout'
import { imageSlot, noteImages } from '../../shared/noteImages'
import { readNotePNG } from './notePNG'

const blockLimit = 4096

function bounds(range: unknown) {
  if (Array.isArray(range) && range.length === 2) return { location: range[0], length: range[1] }
  if (typeof range === 'string') {
    const match = /^\{\s*(\d{1,7})\s*,\s*(\d{1,7})\s*\}$/.exec(range)
    if (match) return { location: Number(match[1]), length: Number(match[2]) }
  }
  const { location, length } = dict(range)
  return { location, length }
}

// These are AppKit offsets in the original UTF-16 string. Validate the
// ranges within their own block before moving them into the final Note.
function property(raw: unknown, text: string) {
  const prop = dict(unwrap(dict(raw).richText ?? raw))
  const { location, length } = bounds(prop.range)
  if (typeof location !== 'number' || typeof length !== 'number') return
  const mark = unwrap(prop.value)
  const keys = Object.keys(dict(mark))
  const type = string(mark) || (keys.length === 1 && keys[0])
  if (!type) return
  const value = unwrap(dict(mark)[type])
  const payload = dict(value)
  if (type === 'image') {
    if (!Number.isInteger(location) || length !== 1 || text[location] !== imageSlot) return
    const png = readNotePNG(unwrap(payload.image ?? value), true)
    if (png) return { type: 'image', location, png }
    return
  }
  if (type === 'formattedHyperlink' || type === 'hyperlink') {
    const target =
      type === 'formattedHyperlink'
        ? string(unwrap(payload.url ?? payload.formattedHyperlink))
        : text.slice(location, location + length)
    if (
      !target ||
      target.length > 8192 ||
      /[\\\s\p{Cc}\p{Bidi_Control}]/u.test(target) ||
      !webURL(target)
    )
      return
    return { type: 'link', location, length, url: target }
  }
  return { type, location, length, level: payload.level }
}

// Accept a keyed JSON object, an alternating Swift dictionary, or an
// ordered array of identified blocks. Never pick an arbitrary winner for
// duplicate keys. Unreferenced blocks may contain older, deleted text.
function blocks(raw: unknown) {
  if (Array.isArray(raw) && raw.length > 2 * blockLimit) return
  const sequence = Array.isArray(raw) && raw.every((v) => typeof dict(v).text === 'string')
  if (Array.isArray(raw) && !sequence && raw.length % 2) return
  const entries: [unknown, unknown][] = sequence ? raw.map((v) => [dict(v).id, v]) : pairs(raw)
  if (!entries.length || entries.length > blockLimit) return
  const map = new Map<string, Dict>()
  for (const [key, value] of entries) {
    const id = documentSource(key)
    const row = dict(unwrap(value))
    if (!id || map.has(id) || (row.id !== undefined && documentSource(row.id) !== id)) return
    map.set(id, row)
  }
  return map
}

export function readScratchpad(note: Dict) {
  const data = dict(unwrap(note.data))
  if (data.type !== undefined && data.type !== 'scratchpad') return
  const pad = dict(unwrap(data.type === 'scratchpad' ? data.contents : data.scratchpad))
  const index = blocks(pad.blocks)
  if (!index) return
  const roots =
    pad.rootBlocks === undefined && index.size === 1 ? [...index.keys()] : list(pad.rootBlocks)
  if (!roots.length || roots.length > index.size) return
  const pending = roots.slice().reverse()
  const seen = new Set<string>()
  const pieces: string[] = []
  const formats: EaselFormat[] = []
  const pictures = noteImages()
  let updated = Math.max(arcMillis(note.createdAt), arcMillis(dict(note.title).lastUpdatedAt))
  let size = 0,
    omitted = false
  while (pending.length) {
    const id = documentSource(pending.pop())
    if (!id || seen.has(id)) return
    const block = index.get(id)
    if (!block) return
    seen.add(id)
    const type = unwrap(block.type)
    if (
      type !== 'fullBlob' &&
      !(Object.hasOwn(dict(type), 'fullBlob') && Object.keys(dict(type)).length === 1)
    )
      return
    const text = block.text
    if (typeof text !== 'string' || text.includes('\0')) return
    if (pieces.length) size++
    if (size + text.length > 1_000_000) return
    const source = list(block.properties)
    const candidates = source.slice(0, maximumRanges - formats.length).map((v) => property(v, text))
    const clean = readFormats(text, candidates)
    let embedded = 0
    for (const entry of candidates)
      if (entry?.png && pictures.add(size + entry.location, entry.png)) embedded++
    if (
      clean.length + embedded !== source.length ||
      (block.properties != null && !Array.isArray(block.properties))
    )
      omitted = true
    for (const f of clean) formats.push({ ...f, location: f.location + size })
    pieces.push(text)
    size += text.length
    updated = Math.max(updated, arcMillis(block.lastUpdatedAt))
    const children = block.content ?? []
    if (!Array.isArray(children) || children.length + pending.length + seen.size > index.size) return
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i])
  }
  return { body: pieces.join('\n'), formats, updated, omitted, ...pictures.finish() }
}
