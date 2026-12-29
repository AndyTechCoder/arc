import { cssRGB, gamma, linear, outsideSRGB } from './gamut'
import type { RGB } from './types'
import { rampPNG } from './rampPNG'

// Sample more densely at the ends, where saturated colors turn fastest.
const offsets = [0, 1, 2, 4, 8, 14, 20, 27, 34, 42, 50, 58, 66, 73, 80, 86, 92, 96, 98, 99, 100]

// Tint the finished gradient. Mixing two already tinted stops in Oklab
// changes their path through the middle, especially for opposite hues.
export function twoColorGradient(keys: RGB[], angle: number, strength: number, ground: number) {
  const [a, b] = keys.map((key) => cssRGB(key))
  const grey = ground / (1 - strength)
  const base: RGB = [grey, grey, grey]
  if (keys.some(outsideSRGB)) {
    // Compositing a second CSS layer could clip the underlying gradient to
    // the screen's gamut before the material has brought it back in range.
    const tint = cssRGB(base)
    const colors = offsets.map(
      (t) =>
        `color-mix(in srgb,color-mix(in oklab,${a},${b} ${t}%) ${strength * 100}%,${tint}) ${t * 0.76}%`,
    )
    return `linear-gradient(${angle}deg in srgb,${colors.join(',')})`
  }
  const tint = cssRGB(base, 1 - strength)
  return `linear-gradient(${angle}deg,${tint},${tint}),linear-gradient(${angle}deg in oklab,${a},${b} 76%)`
}

// The first two dots blend in Oklab across 76% of the projected
// diagonal. The third mixes in linear light from zero at the top to
// 80% at the bottom. Apply the window material and clip only at export.
function ramp([first, second, third]: RGB[], reverse: boolean, vertical: boolean) {
  // Oklab is a linear transform of the cube roots of LMS. Interpolating
  // those roots directly cancels the last matrix with its inverse.
  // Matrices from Björn Ottosson's Oklab definition, linear sRGB D65.
  function roots(color: RGB) {
    const [r, g, b] = color.map(linear)
    return [
      Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
      Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
      Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b),
    ]
  }
  const a = roots(first),
    b = roots(second)
  function sample(t: number): RGB {
    const [l, m, s] = a.map((v, i) => (v + (b[i] - v) * t) ** 3)
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
  }

  const columns = vertical ? 1 : 101
  const rows = vertical ? 201 : 65
  const values = new Float32Array(columns * rows * 3)
  const wash = third.map(linear)
  // Include endpoints and the exact 76% transition in the sampling grid.
  const base = Array.from({ length: vertical ? rows : columns }, (_, i) => {
    const t = i / (vertical ? rows - 1 : columns - 1)
    return sample(Math.min(1, (reverse ? 1 - t : t) / 0.76))
  })
  let offset = 0
  for (let y = 0; y < rows; y++) {
    const amount = (0.8 * y) / (rows - 1)
    for (let x = 0; x < columns; x++) {
      const line = base[vertical ? y : x]
      for (let j = 0; j < 3; j++) values[offset++] = gamma(line[j] * (1 - amount) + wash[j] * amount)
    }
  }
  return { columns, rows, values }
}

// Keep the color map when only the strength or the backdrop changes.
// Different window materials can then share the expensive interpolation.
let last: { key: string; map: ReturnType<typeof ramp> } | undefined
const images = new Map<string, string>()
export function threeColorGradient(keys: RGB[], angle: number, strength: number, ground: number) {
  const id = [angle, strength, ground, ...keys].join(',')
  const cached = images.get(id)
  if (cached) return cached
  const rad = ((angle % 360) * Math.PI) / 180
  const dx = Math.sin(rad),
    dy = -Math.cos(rad)
  const vertical = Math.abs(dx) < 0.0001
  const reverse = vertical ? dy < 0 : dx < 0
  const key = [vertical, reverse, ...keys].join(',')
  if (key !== last?.key) last = { key, map: ramp(keys, reverse, vertical) }
  const { columns, rows, values } = last.map
  const data = rampPNG(columns, rows, values, strength, ground)

  // A shear turns the horizontal axis of the map into the projected
  // diagonal. At 135°, a row starts at -y and spans width + height.
  // Viewport units resolve against each individual SVG image, including
  // while resizing a card. Align the first and last pixel centers with
  // the endpoints to keep the very edges opaque at any resolution.
  const skew = vertical ? 0 : Number((-dy / dx).toFixed(7))
  const extra = vertical ? 0 : 50 / (columns - 1)
  const x = `calc(-${extra}vw - ${100 * Math.max(0, skew) + extra * Math.abs(skew)}vh)`
  const width = `calc(${100 + 2 * extra}vw + ${(100 + 2 * extra) * Math.abs(skew)}vh)`
  const y = 50 / (rows - 1)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100%" height="100%">
  <image preserveAspectRatio="none" transform="matrix(1 0 ${skew} 1 0 0)" width="${width}" height="${100 + 2 * y}%" x="${x}" y="-${y}%" xlink:href="${data}"/>
</svg>`
  const image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
  if (images.size >= 96) images.delete(images.keys().next().value!)
  images.set(id, image)
  return image
}
