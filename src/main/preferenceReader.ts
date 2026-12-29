import { SaxesParser } from 'saxes'
import { arcSwitches, type ArcSettingsPreview, type ArcSwitches } from '../shared/arcPreferences'

// A preferences file can also contain account and site data. Walk only the
// outer dictionary's known Boolean switches. The full switch additionally
// opts into a fixed list of bounded settings. No class decoding or keyed
// unarchiving is performed, even for these keys.
const reversed = 'disableShiftClickToOpenLinksInModal'
const known = new Set<string>([reversed, ...arcSwitches.map(([, name]) => name)])
const maxCount = 65_536
export const maxPreferencesSize = 8 * 1024 * 1024
type Found = Map<string, boolean | undefined>
export interface ExtraSettings {
  names: ReadonlySet<string>
  values: Map<string, unknown>
}
type Selection = ExtraSettings & { stringsOnly?: boolean }
const maxSetting = 65536
function metadata(bytes: Buffer) {
  if (bytes.length > maxSetting) return
  const body = bytes.toString('utf8').trim()
  if (!/^[{["]/.test(body)) return
  try {
    return JSON.parse(body)
  } catch {
    return undefined
  }
}

function invalid(): never {
  throw Error('Choose a valid Arc preferences file in binary or XML format.')
}
function entry(found: Found, key: string, value: boolean | undefined) {
  if (!known.has(key)) return
  if (found.has(key)) invalid()
  found.set(key, value)
}

function binary(data: Buffer, found: Found, extra?: Selection) {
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
  // Inspect only the selected keys. Each extraction has a shared budget,
  // including repeated dictionary references, so cycles and aliasing are bounded.
  let budget = 4 * maxSetting
  function select(index: number, depth = 0): unknown {
    if (depth > 8 || (budget -= 16) < 0) return
    const type = data[index] >> 4
    if (type === 0) return data[index] === 8 ? false : data[index] === 9 ? true : undefined
    if (type === 1 && (data[index] & 15) < 3) return uint(index + 1, 2 ** (data[index] & 15))
    if (type === 2) {
      const width = 2 ** (data[index] & 15)
      if ((width !== 4 && width !== 8) || index + 1 + width > table) return
      const value = width === 4 ? data.readFloatBE(index + 1) : data.readDoubleBE(index + 1)
      return Number.isFinite(value) ? value : undefined
    }
    if (data[index] === 0x33 && index + 9 <= table) {
      // Preserve the plist Date type. Other settings must not interpret a
      // timestamp as a numeric preference, name or address.
      const seconds = data.readDoubleBE(index + 1)
      if (Number.isFinite(seconds)) return new Date(Math.round((seconds + 978307200) * 1000))
      return
    }
    if (type >= 4 && type <= 7) {
      const { at: start, length: n } = sized(index, type === 6 ? 2 : 1)
      if (n > maxSetting || (budget -= n) < 0) return
      if (type === 4) return metadata(data.subarray(start, start + n))
      if (type === 6) return utf16.decode(data.subarray(start, start + n * 2))
      return data.toString('utf8', start, start + n)
    }
    if (type !== 10 && type !== 13) return
    const { at: start, length: n } = sized(index, refWidth * (type === 10 ? 1 : 2))
    if (n > 2048) return
    const field = (i: number) => select(offset(uint(start + i * refWidth, refWidth)), depth + 1)
    if (type === 10) {
      const result: unknown[] = []
      for (let i = 0; i < n && budget > 0; i++) result.push(field(i))
      return result
    }
    const result: Record<string, unknown> = Object.create(null)
    for (let i = 0; i < n && budget > 0; i++) {
      const name = field(i)
      if (typeof name === 'string' && name.length <= 256) result[name] = field(n + i)
    }
    return result
  }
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
    if (extra?.names.has(name)) {
      // As with the Boolean switches, a second copy of a selected key
      // makes the preferences ambiguous. Do not silently use the last one.
      if (extra.values.has(name) || (extra.stringsOnly && ![5, 6, 7].includes(data[value] >> 4)))
        invalid()
      extra.values.set(name, select(value))
    }
    entry(found, name, data[value] === 8 ? false : data[value] === 9 ? true : undefined)
  }
}

function xml(data: Buffer, found: Found, extra?: Selection) {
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
  let budget = 4 * maxSetting
  type Frame = { text: string; children: unknown[] }
  const stack: Frame[] = []
  function selected(frame: Frame, tag: string): unknown {
    const { text, children } = frame
    if (text.length > maxSetting) return
    if (tag === 'key' || tag === 'string') return text
    if (tag === 'true' || tag === 'false') return tag === 'true'
    if (tag === 'integer' && /^\d{1,8}$/.test(text)) return Number(text)
    if (tag === 'real' && text.length <= 48 && /^[+-]?\d+(\.\d*)?([eE][+-]?\d+)?$/.test(text)) {
      const value = Number(text)
      return Number.isFinite(value) ? value : undefined
    }
    if (tag === 'date' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$/.test(text)) {
      const date = new Date(text)
      if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== text.slice(0, 19))
        return
      return date
    }
    if (tag === 'data') return metadata(Buffer.from(text, 'base64'))
    if (tag === 'array') return children
    if (tag !== 'dict') return
    const out: Record<string, unknown> = Object.create(null)
    for (let i = 0; i + 1 < children.length; i += 2) {
      const key = children[i]
      if (typeof key === 'string' && key.length <= 256) out[key] = children[i + 1]
    }
    return out
  }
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
      if (
        name !== undefined &&
        extra?.names.has(name) &&
        (extra.values.has(name) || (extra.stringsOnly && tag.name !== 'string'))
      )
        invalid()
      scalar = ['key', 'true', 'false'].includes(tag.name)
      text = ''
    } else if (depth > 3 && (scalar || (extra?.stringsOnly && stack.length))) invalid()
    if ((depth === 3 && name !== undefined && extra?.names.has(name)) || (depth > 3 && stack.length)) {
      budget -= 16
      if (depth > 11 || budget < 0) {
        stack.length = 0
        return
      }
      stack.push({ text: '', children: [] })
    }
  })
  function content(s: string) {
    const current = stack.at(-1)
    if (current) {
      if ((budget -= s.length) < 0) stack.length = 0
      else current.text += s
    }
    if (depth === 3 && scalar) {
      if (text.length < 97) text += s.slice(0, 97)
    } else if (depth < 3 && s.trim()) invalid()
  }
  parser.on('text', content)
  parser.on('cdata', content)
  parser.on('closetag', (tag) => {
    const frame = stack.pop()
    if (frame) {
      const value = selected(frame, tag.name)
      if (stack.length) stack[stack.length - 1].children.push(value)
      else if (name !== undefined && depth === 3) extra?.values.set(name, value)
    }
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

function parsePlist(data: Buffer, extra?: Selection) {
  const found: Found = new Map()
  if (data.toString('latin1', 0, 8) === 'bplist00') binary(data, found, extra)
  else xml(data, found, extra)
  return found
}

// Internet locations use the same plist container as preferences. Only
// a single, literal top-level string is a URL. Never decode a data blob,
// dictionary, nested string or a duplicate key as a link.
export function readPlistString(data: Buffer, key: string) {
  if (data.length > maxSetting) return
  const values = new Map<string, unknown>()
  try {
    parsePlist(data, { names: new Set([key]), values, stringsOnly: true })
    const value = values.get(key)
    if (typeof value === 'string') return value
  } catch {
    // Invalid contents never leave the parser.
  }
  return
}

export function readArcPreferences(
  data: Buffer,
  extra?: ExtraSettings,
): Omit<ArcSettingsPreview, 'ticket'> {
  if (data.length > maxPreferencesSize) throw Error('Choose a preferences file up to 8 MB.')
  let found: Found
  try {
    found = parsePlist(data, extra)
  } catch {
    // Parser errors can contain nearby text from the selected file.
    invalid()
  }
  const values: ArcSwitches = {}
  for (const [name, key, negative] of arcSwitches) {
    const value = found.get(key)
    if (typeof value === 'boolean') values[name] = negative ? !value : value
  }
  const inferredShift =
    !found.has('shiftClickModalEntryPointEnabled') && typeof found.get(reversed) === 'boolean'
  if (inferredShift) values.shiftPeek = !found.get(reversed)
  return { values, inferredShift }
}
