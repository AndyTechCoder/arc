import { crc32 } from 'node:zlib'
import { noteImageSize, pngPrefix } from '../../shared/noteImages'

// Inline PNG data only. ZIP references are resolved separately in the
// import worker, after indexing the user's explicitly selected archive.
export function readNotePNG(source: unknown, raw = false) {
  if (typeof source !== 'string') return
  const prefix = source.slice(0, pngPrefix.length).toLowerCase() === pngPrefix
  if (!prefix && !raw) return
  const png = (prefix ? source.slice(pngPrefix.length) : source).replace(/[ \r\n\t]/g, '')
  return staticPNG(png)
}

// Shared by Note attachments and saved tab artwork. Callers also enforce
// their own, narrower size and dimension limits.
export function staticPNG(png: string) {
  if (!noteImageSize(png)) return
  const bytes = Buffer.from(png, 'base64')
  if (bytes.toString('base64') !== png) return

  // Keep the original pixel stream, transparency and color information.
  // Drop ancillary text, embedded file metadata and private chunks. Reject
  // animation, bad checksums, unknown critical chunks and trailing bytes.
  const chunks = [bytes.subarray(0, 8)]
  let found = false,
    count = 0
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const len = bytes.readUInt32BE(offset)
    const end = offset + len + 12
    if (
      ++count > 4096 ||
      end > bytes.length ||
      crc32(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)
    )
      return
    const type = bytes.toString('latin1', offset + 4, offset + 8)
    if (!/^[a-zA-Z]{4}$/.test(type)) return
    switch (type) {
      case 'IHDR':
        if (offset !== 8 || len !== 13 || bytes[26] || bytes[27] || bytes[28] > 1) return
        break
      case 'IDAT':
        if (len) found = true
        break
      case 'IEND':
        if (!found || len || end !== bytes.length) return
        return Buffer.concat([...chunks, bytes.subarray(offset)]).toString('base64')
      case 'PLTE':
      case 'tRNS':
      case 'sRGB':
      case 'gAMA':
      case 'cHRM':
        if (found || len > 768) return
        break
      case 'acTL':
      case 'fcTL':
      case 'fdAT':
        return
      default:
        if (!/^[a-z]/.test(type)) return
        offset = end
        continue
    }
    chunks.push(bytes.subarray(offset, end))
    offset = end
  }
  return
}
