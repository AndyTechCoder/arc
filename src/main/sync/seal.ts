import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const magic = Buffer.from('Arc Rebuilt Sidebar v1\n')
const checksum = (key: Buffer) => createHash('sha256').update(magic).update(key).digest().subarray(0, 3)
export const newSecret = () => randomBytes(32)
export const newDevice = () => randomBytes(16).toString('hex')
export const maxFileBytes = 16 * 1024 * 1024

// The Recovery Card encodes a random 256-bit key, not a human password.
// Three extra bytes catch transcription errors before opening any files.
export function encodePhrase(key: Buffer) {
  if (key.length !== 32) throw Error('Unexpected Recovery Card size.')
  let bits = 0,
    pending = 0,
    text = ''
  for (const byte of Buffer.concat([key, checksum(key)])) {
    pending = (pending << 8) | byte
    bits += 8
    while (bits >= 5) {
      bits -= 5
      text += alphabet[(pending >>> bits) & 31]
    }
  }
  return text.match(/.{7}/g)!.join('-')
}
export function decodePhrase(input: string) {
  const invalid = () => Error('Check your Recovery Phrase. Use the card saved from Arc Rebuilt.')
  if (typeof input !== 'string' || input.length > 160) throw invalid()
  const text = input.toUpperCase().replace(/[\s-]/g, '').replaceAll('O', '0').replace(/[IL]/g, '1')
  if (text.length !== 56) throw invalid()
  const bytes = Buffer.alloc(35)
  let bits = 0,
    pending = 0,
    index = 0
  for (const c of text) {
    const value = alphabet.indexOf(c)
    if (value < 0) throw invalid()
    pending = (pending << 5) | value
    bits += 5
    if (bits >= 8) {
      bits -= 8
      bytes[index++] = pending >>> bits
    }
  }
  const key = bytes.subarray(0, 32)
  if (!timingSafeEqual(checksum(key), bytes.subarray(32))) {
    bytes.fill(0)
    throw invalid()
  }
  return key
}

// Authenticate the purpose and the device filename as well as the data.
// A valid device snapshot cannot be substituted for local bookkeeping,
// the folder header, or a different device's contribution.
const context = (name: string) => Buffer.concat([magic, Buffer.from(name, 'utf8')])
export function seal(key: Buffer, name: string, data: unknown) {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(context(name))
  const content = Buffer.from(JSON.stringify(data), 'utf8')
  if (content.length > maxFileBytes - magic.length - 28)
    throw Error('The encrypted sidebar is too large. Reduce the number of synced tabs.')
  const ciphertext = Buffer.concat([cipher.update(content), cipher.final()])
  return Buffer.concat([magic, nonce, cipher.getAuthTag(), ciphertext])
}
export function unseal(key: Buffer, name: string, file: Buffer): unknown {
  const start = magic.length
  if (file.length <= start + 28 || file.length > maxFileBytes || !file.subarray(0, start).equals(magic))
    throw Error('This sidebar file is incomplete or requires another version of Arc Rebuilt.')
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, file.subarray(start, start + 12))
    decipher.setAAD(context(name))
    decipher.setAuthTag(file.subarray(start + 12, start + 28))
    const bytes = Buffer.concat([decipher.update(file.subarray(start + 28)), decipher.final()])
    return JSON.parse(bytes.toString('utf8')) as unknown
  } catch {
    throw Error(
      'Could not unlock this sidebar. Check the Recovery Card and wait for your folder to finish syncing.',
    )
  }
}
