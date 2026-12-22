// Read the single-level multipart/related snapshots produced by Chromium.
// Each part stays in memory. A Content-Location is a lookup key within this
// message and can never be treated as a path or a network request.
export const maxArchive = 96 * 1024 * 1024
export const maxResources = 8192
export interface ArchivePart {
  url: string
  cid?: string
  type: string
  charset?: string
  data: Uint8Array
}

function headers(bytes: Buffer) {
  const block = bytes.subarray(0, 65536).toString('latin1')
  const end = /\r?\n\r?\n/.exec(block)
  if (!end) throw Error('Missing archive headers')
  const lines = block
    .slice(0, end.index)
    .replace(/\r?\n[ \t]+/g, ' ')
    .split(/\r?\n/)
  const fields = new Map<string, string>()
  for (const line of lines) {
    const colon = line.indexOf(':')
    if (colon < 1) continue
    const name = line.slice(0, colon).trim().toLowerCase()
    if (!fields.has(name)) fields.set(name, line.slice(colon + 1).trim())
  }
  return { fields, offset: end.index + end[0].length }
}

function attribute(value: string, key: string) {
  return new RegExp('(?:^|;)\\s*' + key + '\\s*=\\s*(?:"([^"]*)"|([^\\s;"]+))', 'i')
    .exec(value)
    ?.slice(1)
    .find((v) => v !== undefined)
}

function hex(c: number) {
  if (c >= 48 && c <= 57) return c - 48
  if (c >= 65 && c <= 70) return c - 55
  if (c >= 97 && c <= 102) return c - 87
  return -1
}

function decode(source: Buffer, encoding: string) {
  switch (encoding.toLowerCase()) {
    case 'base64':
      return Buffer.from(source.toString('latin1'), 'base64')
    case 'quoted-printable': {
      const out = Buffer.allocUnsafe(source.length)
      let count = 0
      for (let i = 0; i < source.length; i++) {
        const c = source[i]
        if (c === 61) {
          if (source[i + 1] === 10) {
            i++
            continue
          }
          if (source[i + 1] === 13 && source[i + 2] === 10) {
            i += 2
            continue
          }
          const high = hex(source[i + 1]),
            low = hex(source[i + 2])
          if (high !== -1 && low !== -1) {
            out[count++] = high * 16 + low
            i += 2
            continue
          }
        }
        out[count++] = c
      }
      return out.subarray(0, count)
    }
    case '':
    case 'binary':
    case '7bit':
    case '8bit':
      return source
    default:
      throw Error('Unknown archive part encoding')
  }
}

const withoutBrackets = (id?: string) => id?.replace(/^<|>$/g, '')
export function archiveParts(input: Uint8Array) {
  if (input.length > maxArchive) throw Error('Web archive is too large')
  const bytes = Buffer.from(input.buffer, input.byteOffset, input.byteLength)
  const { fields, offset } = headers(bytes)
  const content = fields.get('content-type') ?? ''
  const token = attribute(content, 'boundary')
  if (!/^multipart\/related(?:\s*;|$)/i.test(content) || !token || !/^[\x20-\x7e]{1,200}$/.test(token))
    throw Error('Expected a multipart web archive')
  const marker = Buffer.from('--' + token, 'ascii')
  const snapshot =
    URL.parse(fields.get('snapshot-content-location') ?? '')?.href || 'https://offline.invalid/'
  const start = withoutBrackets(attribute(content, 'start'))
  const parts: ArchivePart[] = []
  let first = -1,
    cursor = offset
  let complete = false
  while (cursor < bytes.length) {
    const at = bytes.indexOf(marker, cursor)
    if (at === -1) break
    cursor = at + marker.length
    if (at !== offset && bytes[at - 1] !== 10) continue
    const close = bytes[cursor] === 45 && bytes[cursor + 1] === 45
    if (close) cursor += 2
    while (bytes[cursor] === 32 || bytes[cursor] === 9) cursor++
    if (bytes[cursor] === 13) cursor++
    if (bytes[cursor] !== 10 && cursor !== bytes.length) continue
    if (first >= 0) {
      if (parts.length >= maxResources) throw Error('Too many web archive parts')
      const end = at - (bytes[at - 2] === 13 ? 2 : 1)
      const block = bytes.subarray(first, end)
      const { fields: part, offset: body } = headers(block)
      const rawType = part.get('content-type') ?? ''
      const type = rawType.split(';', 1)[0].toLowerCase().trim()
      const cid = withoutBrackets(part.get('content-id'))
      const location = part.get('content-location')
      const url = location ? URL.parse(location, snapshot)?.href : undefined
      parts.push({
        url: url || (type === 'text/html' ? snapshot : cid ? 'cid:' + cid : ''),
        cid,
        type,
        charset: attribute(rawType, 'charset'),
        data: decode(block.subarray(body), part.get('content-transfer-encoding') ?? ''),
      })
    }
    if (close) {
      complete = true
      break
    }
    first = ++cursor
  }
  const main = parts.findIndex((part) => part.type === 'text/html' && (!start || part.cid === start))
  if (!complete || main < 0 || !parts[main].data.length) throw Error('Incomplete web archive')
  if (main) parts.unshift(parts.splice(main, 1)[0])
  return parts
}
