import { zlibSync } from 'fflate'

// The same tiny, opaque RGB ramp is used by CSS in windows, thumbnail
// cards and the theme editor. Encode it without a DOM, a GPU readback or
// a remote asset. PNG's Sub filter keeps smooth runs cheap to compress.
function crc(bytes: Uint8Array) {
  let value = -1
  for (const byte of bytes) {
    value ^= byte
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  }
  return ~value
}

export function rampPNG(
  width: number,
  height: number,
  colors: Float32Array,
  strength: number,
  ground: number,
) {
  const header = new Uint8Array(13)
  const size = new DataView(header.buffer)
  size.setUint32(0, width)
  size.setUint32(4, height)
  header.set([8, 2], 8)
  const stride = 3 * width
  const lines = new Uint8Array((stride + 1) * height)
  const row = new Uint8ClampedArray(stride)
  let src = 0,
    dest = 0
  for (let y = 0; y < height; y++) {
    lines[dest++] = 1
    for (let x = 0; x < stride; x++) {
      row[x] = 255 * (ground + strength * colors[src++])
      lines[dest++] = x < 3 ? row[x] : row[x] - row[x - 3]
    }
  }
  const compressed = zlibSync(lines, { level: 1 })
  const image = new Uint8Array(8 + 3 * 12 + header.length + compressed.length)
  image.set([137, 80, 78, 71, 13, 10, 26, 10])
  const data = new DataView(image.buffer)
  let offset = 8
  function chunk(name: string, value: Uint8Array) {
    data.setUint32(offset, value.length)
    image.set(new TextEncoder().encode(name), offset + 4)
    image.set(value, offset + 8)
    const end = offset + 8 + value.length
    data.setUint32(end, crc(image.subarray(offset + 4, end)))
    offset = end + 4
  }
  chunk('IHDR', header)
  chunk('IDAT', compressed)
  chunk('IEND', new Uint8Array(0))
  return 'data:image/png;base64,' + btoa(String.fromCharCode(...image))
}
