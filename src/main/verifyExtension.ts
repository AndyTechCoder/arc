import { createHash, createPublicKey, verify } from 'node:crypto'
import { unzipSync } from 'fflate'

const max = 64 * 1024 * 1024

// The CRX3 envelope uses nested length-delimited protobuf messages. Only
// accept the wire types used by the header, proofs and signed ID.
function fields(bytes: Buffer, tag: number) {
  let position = 0
  function read() {
    let value = 0
    for (let shift = 0; shift < 35 && position < bytes.length; shift += 7) {
      const part = bytes[position++]
      value += (part & 127) * 2 ** shift
      if (!(part & 128)) return value
    }
    throw Error('Malformed CRX3 field.')
  }
  const matches: Buffer[] = []
  while (position < bytes.length) {
    const key = read()
    if (key % 8 !== 2) throw Error('Unsupported CRX3 field.')
    const size = read()
    if (size > bytes.length - position) throw Error('Truncated CRX3 field.')
    if (key === tag * 8 + 2) matches.push(bytes.subarray(position, position + size))
    position += size
  }
  return matches
}
function field(bytes: Buffer, tag: number) {
  const found = fields(bytes, tag)
  if (found.length !== 1) throw Error('Missing or repeated CRX3 field.')
  return found[0]
}

export function publisherID(key: Buffer) {
  return createHash('sha256')
    .update(key)
    .digest('hex')
    .slice(0, 32)
    .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
}
export function verifyExtension(bytes: Buffer, id: string) {
  if (
    bytes.length < 13 ||
    bytes.length > max ||
    bytes.toString('ascii', 0, 4) !== 'Cr24' ||
    bytes.readUInt32LE(4) !== 3
  )
    throw Error('Expected a CRX3 package.')
  const size = bytes.readUInt32LE(8)
  if (size > 1024 * 1024 || size + 12 >= bytes.length) throw Error('Invalid CRX3 header size.')
  const header = bytes.subarray(12, 12 + size)
  const contents = bytes.subarray(12 + size)
  const signed = field(header, 10000)
  const expected = field(signed, 1)
  const sizeBytes = Buffer.alloc(4)
  sizeBytes.writeUInt32LE(signed.length)
  const payload = Buffer.concat([Buffer.from('CRX3 SignedData\0'), sizeBytes, signed, contents])
  // A store package may carry additional proofs. The matching signature
  // has to belong to the public key of the already installed extension.
  for (const tag of [2, 3]) {
    for (const entry of fields(header, tag)) {
      const pub = field(entry, 1)
      if (
        publisherID(pub) !== id ||
        !createHash('sha256').update(pub).digest().subarray(0, 16).equals(expected)
      )
        continue
      const key = createPublicKey({ type: 'spki', format: 'der', key: pub })
      if (key.asymmetricKeyType !== (tag === 2 ? 'rsa' : 'ec')) continue
      if (verify('sha256', payload, key, field(entry, 2)))
        return { contents, publicKey: pub.toString('base64') }
    }
  }
  throw Error('The extension package does not match the installed publisher.')
}

export function newerVersion(candidate: unknown, current: string): candidate is string {
  if (typeof candidate !== 'string' || !/^\d{1,5}(?:\.\d{1,5}){0,3}$/.test(candidate)) return false
  const a = candidate.split('.').map(Number)
  if (a.some((n) => n > 65535)) return false
  const b = current.split('.').map(Number)
  for (let i = 0; i < 4; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return false
}

export function unpackUpdate(bytes: Buffer, id: string, current: string) {
  const { contents, publicKey } = verifyExtension(bytes, id)
  let remaining = max * 2
  let count = 0
  const files = unzipSync(contents, {
    filter(entry) {
      const parts = entry.name.split('/')
      if (entry.name.endsWith('/')) parts.pop()
      if (
        ++count > 10000 ||
        (remaining -= entry.originalSize) < 0 ||
        /[\\:\u0000]/.test(entry.name) ||
        parts.some((name) => !name || name === '.' || name === '..' || name === '__proto__')
      )
        throw Error('Unsupported extension archive.')
      return !entry.name.endsWith('/')
    },
  })
  const raw = files['manifest.json']
  if (!raw || raw.length > 2 * 1024 * 1024) throw Error('Missing extension manifest.')
  const manifest = JSON.parse(
    Buffer.from(raw)
      .toString()
      .replace(/^\uFEFF/, ''),
  )
  if (manifest?.manifest_version !== 3 || typeof manifest.name !== 'string')
    throw Error('Expected a Manifest V3 package.')
  if (!newerVersion(manifest.version, current)) return
  manifest.key = publicKey
  files['manifest.json'] = Buffer.from(JSON.stringify(manifest, null, 2))
  return { manifest, files }
}
