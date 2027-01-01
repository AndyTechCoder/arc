import { zlibSync } from 'fflate'
import { toDisplayP3 } from './gamut'

// The same tiny, opaque RGB ramp is used by CSS in windows, thumbnail
// cards and the theme editor. Encode it without a DOM, a GPU readback or
// a remote asset. PNG's Sub filter keeps smooth runs cheap to compress.
// PNG uses the same eight CRC steps for every byte in each image.
// Compute them once, including for the repeated IDAT chunks during a drag.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  return value
})

function crc(bytes: Uint8Array) {
  let value = -1
  for (let i = 0; i < bytes.length; i++) value = (value >>> 8) ^ crcTable[(value ^ bytes[i]) & 0xff]
  return ~value
}

export function rampPNG(
  width: number,
  height: number,
  colors: Float32Array,
  strength: number,
  ground: number,
) {
  // A matrix round trip can put pure red a fraction below zero in
  // another channel. Only switch spaces beyond half a sample.
  let wide = false
  for (let i = 0; i < colors.length; i++) {
    const channel = 255 * (ground + strength * colors[i])
    if (channel < -0.5 || channel > 255.5) {
      wide = true
      break
    }
  }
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
    if (wide) {
      for (let x = 0; x < stride; x += 3) {
        // Beyond the end of the diagonal the same sample can cover a
        // quarter of a row. Its color conversion is identical too.
        if (
          x > 0 &&
          colors[src] === colors[src - 3] &&
          colors[src + 1] === colors[src - 2] &&
          colors[src + 2] === colors[src - 1]
        ) {
          row[x] = row[x - 3]
          row[x + 1] = row[x - 2]
          row[x + 2] = row[x - 1]
          src += 3
          continue
        }
        const color = toDisplayP3([
          ground + strength * colors[src],
          ground + strength * colors[src + 1],
          ground + strength * colors[src + 2],
        ])
        src += 3
        for (let i = 0; i < 3; i++) row[x + i] = 255 * color[i]
      }
    } else {
      for (let x = 0; x < stride; x++) row[x] = 255 * (ground + strength * colors[src++])
    }
    lines[dest++] = 1
    for (let x = 0; x < stride; x++) lines[dest++] = x < 3 ? row[x] : row[x] - row[x - 3]
  }
  const compressed = zlibSync(lines, { level: 1 })
  const image = new Uint8Array(8 + 3 * 12 + header.length + compressed.length + (wide ? 16 : 0))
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
  // PNG cICP: Display P3 primaries, sRGB transfer, full-range RGB pixels.
  if (wide) chunk('cICP', new Uint8Array([12, 13, 0, 1]))
  chunk('IDAT', compressed)
  chunk('IEND', new Uint8Array(0))
  // Chromium can encode the byte array directly. Older Node versions
  // used by the local tools still need a binary string.
  const dataURL =
    typeof image.toBase64 === 'function' ? image.toBase64() : btoa(String.fromCharCode(...image))
  return 'data:image/png;base64,' + dataURL
}
