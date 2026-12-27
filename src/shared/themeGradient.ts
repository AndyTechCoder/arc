import { cssRGB, outsideSRGB } from './gamut'
import type { RGB } from './types'

// Native SVG gradients only interpolate in sRGB or linear RGB. Sample the
// Oklab base more densely at the ends, where saturated colors turn fastest.
const offsets = [0, 1, 2, 4, 8, 14, 20, 27, 34, 42, 50, 58, 66, 73, 80, 86, 92, 96, 98, 99, 100]
const stops = offsets
  .map((t) => `<stop offset="${t}%" stop-color="color-mix(in oklab,var(--a),var(--b) ${t}%)"/>`)
  .join('')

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

// CSS measures a diagonal against the projection of the whole box. Use
// the image viewport so the same fill also works on small Space previews.
function axis(angle: number) {
  const rad = (angle * Math.PI) / 180
  const dx = Math.sin(rad),
    dy = -Math.cos(rad)
  const end = (unit: number, vertical: boolean) => {
    const start = unit < 0 ? 100 : 0
    const x = Number(((vertical ? 0 : start) + 76 * unit * Math.abs(dx)).toFixed(6))
    const y = Number(((vertical ? start : 0) + 76 * unit * Math.abs(dy)).toFixed(6))
    return `calc(${x}vw ${y < 0 ? '-' : '+'} ${Math.abs(y)}vh)`
  }
  // With the regular 135° direction both ends are 38vw + 38vh.
  return `x1="${dx < 0 ? 100 : 0}%" y1="${dy < 0 ? 100 : 0}%" x2="${end(dx, false)}" y2="${end(dy, true)}"`
}

// A window, the Library and live previews can all request the same image
// on every pointer event. Bound the cache during sustained wheel drags.
const images = new Map<string, string>()

// The second layer on a three-dot Space is clear across the top and
// reaches 80% of the third color at the bottom. Mix in linear light
// first, then apply the material in sRGB. Stacking two CSS gradients
// composites in display space, leaving the middle too dark and muddy.
export function threeColorGradient(keys: RGB[], angle: number, strength: number, ground: number) {
  const id = [angle, strength, ground, ...keys].join(',')
  const cached = images.get(id)
  if (cached) return cached
  const [a, b, c] = keys.map((k) => cssRGB(k))
  const size = 'width="100%" height="100%"'
  const transfer = ['R', 'G', 'B']
    .map((ch) => `<feFunc${ch} type="linear" slope="${strength}" intercept="${ground}"/>`)
    .join('')
  // Only numeric channels and geometry are interpolated into this image.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${size}>
  <defs>
    <linearGradient id="base" gradientUnits="userSpaceOnUse" ${axis(angle)} style="--a:${a};--b:${b}">${stops}</linearGradient>
    <linearGradient id="wash" x1="0" x2="0" y1="0" y2="1">
      <stop stop-color="${c}" stop-opacity="0"/>
      <stop offset="1" stop-color="${c}" stop-opacity=".8"/>
    </linearGradient>
    <rect id="third" ${size} fill="url(#wash)"/>
    <filter id="mix" x="0%" y="0%" ${size} color-interpolation-filters="linearRGB">
      <feImage xlink:href="#third" result="top"/>
      <feComposite in="top" in2="SourceGraphic" operator="over"/>
      <feComponentTransfer color-interpolation-filters="sRGB">${transfer}</feComponentTransfer>
    </filter>
  </defs>
  <rect ${size} fill="url(#base)" filter="url(#mix)"/>
</svg>`
  const image = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`
  if (images.size >= 96) images.delete(images.keys().next().value!)
  images.set(id, image)
  return image
}
