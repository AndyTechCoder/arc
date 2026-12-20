import { SaxesParser } from 'saxes'
import { arcSwitches, type ArcSettingsPreview, type ArcSwitches } from '../shared/arcPreferences'

// A preferences file can also contain account and site data. Walk only the
// outer dictionary's known Boolean switches. Never deserialize its subtrees,
// keyed archives, custom classes, string values or data blobs.
const reversed = 'disableShiftClickToOpenLinksInModal'
const known = new Set<string>([reversed, ...arcSwitches.map(([, name]) => name)])
const maxCount = 65_536
export const maxPreferencesSize = 8 * 1024 * 1024
type Found = Map<string, boolean | undefined>

function invalid(): never {
  throw Error('Choose a valid Arc preferences file in binary or XML format.')
}
function entry(found: Found, key: string, value: boolean | undefined) {
  if (!known.has(key)) return
  if (found.has(key)) invalid()
  found.set(key, value)
}

function binary(data: Buffer, found: Found) {
  const trailer = data.length - 32
  if (trailer < 10) invalid()
  const offsetWidth = data[trailer + 6]
  const refWidth = data[trailer + 7]
  // All valid offsets, object IDs and lengths for this file size fit in
  // 32 bits. Writers may use eight-byte fields even in a small file.
  function uint(at: number, width: number) {
    if (width < 1 || width > 8 || at < 0 || at + width > data.length) invalid()
    while (width > 4) {
      if (data[at++] !== 0) invalid()
      width--
    }
    return data.readUIntBE(at, width)
  }
  const count = uint(trailer + 8, 8)
  const root = uint(trailer + 16, 8)
  const table = uint(trailer + 24, 8)
  if (
    !count ||
    root >= count ||
    offsetWidth < 1 ||
    offsetWidth > 8 ||
    refWidth < 1 ||
    refWidth > 8 ||
    table < 9 ||
    table + count * offsetWidth !== trailer
  )
    invalid()

  function offset(id: number) {
    if (id >= count) invalid()
    const at = uint(table + id * offsetWidth, offsetWidth)
    if (at < 8 || at >= table) invalid()
    return at
  }
  function sized(at: number, stride: number) {
    let length = data[at++] & 15
    if (length === 15) {
      const int = data[at++]
      if (int < 0x10 || int > 0x13) invalid()
      const bytes = 2 ** (int & 15)
      length = uint(at, bytes)
      at += bytes
    }
    if (at + length * stride > table) invalid()
    return { at, length }
  }

  const dict = offset(root)
  if (data[dict] >> 4 !== 13) invalid()
  const { at, length } = sized(dict, refWidth * 2)
  if (length > maxCount) invalid()
  const utf16 = new TextDecoder('utf-16be', { fatal: true })
  for (let i = 0; i < length; i++) {
    const key = offset(uint(at + i * refWidth, refWidth))
    const value = offset(uint(at + (length + i) * refWidth, refWidth))
    const kind = data[key] >> 4
    if (kind !== 5 && kind !== 6 && kind !== 7) invalid()
    const part = sized(key, kind === 6 ? 2 : 1)
    if (part.length > 96) continue
    const name =
      kind === 6
        ? utf16.decode(data.subarray(part.at, part.at + part.length * 2))
        : data.toString('latin1', part.at, part.at + part.length)
    // Integers 0 and 1 are different objects from CFBoolean false and true.
    entry(found, name, data[value] === 8 ? false : data[value] === 9 ? true : undefined)
  }
}

function xml(data: Buffer, found: Found) {
  const charset =
    data[0] === 0xfe && data[1] === 0xff
      ? 'utf-16be'
      : data[0] === 0xff && data[1] === 0xfe
        ? 'utf-16le'
        : 'utf-8'
  const parser = new SaxesParser()
  let depth = 0
  let dict = false
  let count = 0
  let text = ''
  let name: string | undefined
  let scalar = false
  // Saxes never loads external DTDs. Arc uses Apple's standard declaration.
  parser.on('doctype', (body) => {
    if (body.includes('[')) invalid()
  })
  parser.on('opentag', (tag) => {
    if (++depth > 128) invalid()
    if (depth === 1 && tag.name !== 'plist') invalid()
    if (depth === 2) {
      if (dict || tag.name !== 'dict') invalid()
      dict = true
    }
    if (depth === 3) {
      if ((name === undefined) !== (tag.name === 'key')) invalid()
      scalar = ['key', 'true', 'false'].includes(tag.name)
      text = ''
    } else if (depth > 3 && scalar) invalid()
  })
  function content(s: string) {
    if (depth === 3 && scalar) {
      if (text.length < 97) text += s.slice(0, 97)
    } else if (depth < 3 && s.trim()) invalid()
  }
  parser.on('text', content)
  parser.on('cdata', content)
  parser.on('closetag', (tag) => {
    if (depth-- !== 3) return
    if (tag.name === 'key') {
      if (++count > maxCount) invalid()
      name = text
    } else {
      if (scalar && text.length) invalid()
      entry(found, name!, scalar ? tag.name === 'true' : undefined)
      name = undefined
    }
  })
  parser.write(new TextDecoder(charset, { fatal: true }).decode(data)).close()
  if (!dict || name !== undefined) invalid()
}

export function readArcPreferences(data: Buffer): Omit<ArcSettingsPreview, 'ticket'> {
  if (data.length > maxPreferencesSize) throw Error('Choose a preferences file up to 8 MB.')
  const found: Found = new Map()
  try {
    if (data.toString('latin1', 0, 8) === 'bplist00') binary(data, found)
    else xml(data, found)
  } catch {
    // Parser errors can contain nearby text from the selected file.
    invalid()
  }
  const values: ArcSwitches = {}
  for (const [name, key] of arcSwitches) {
    const value = found.get(key)
    if (typeof value === 'boolean') values[name] = value
  }
  const inferredShift =
    !found.has('shiftClickModalEntryPointEnabled') && typeof found.get(reversed) === 'boolean'
  if (inferredShift) values.shiftPeek = !found.get(reversed)
  return { values, inferredShift }
}
