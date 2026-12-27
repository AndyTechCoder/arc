import type { RGB, Theme } from './types'
import { channels, fromLinearP3, hexColor, linear, matchingRGB, toDisplayP3 } from './gamut'

export const paints = [
  ['#f2eae4', '#f29bbb', '#a6729d', '#f25e6b', '#ff8558', '#f8d558', '#34e895', '#6cbad9', '#666789'],
  ['#f2eae4', '#f29bbb', '#a6729d', '#f25e6b', '#ff8558', '#f8d558', '#34e895', '#6cbad9', '#666789'],
  ['#fefbfa', '#ffe9f3', '#f1d1ec', '#ffcbd1', '#ffe0d3', '#fff9e5', '#defdeb', '#dcf3fc', '#c5c6e5'],
  ['#4e3a5a', '#693558', '#8f4042', '#b16d40', '#d7b35d', '#cdcca4', '#7aa982', '#226149', '#26456b'],
  ['#ffffff', '#e6e6e6', '#cccccc', '#b2b2b2', '#808080', '#666666', '#333333', '#1a1a1a', '#000000'],
]

// Arc stores extended RGB channels. The catalog values below retain the
// original rounding after converting the first swatch's HSB turn back to sRGB.
const secondSwatches = [
  '#eff1e3',
  '#efb19b',
  '#a6727f',
  '#eaaf5a',
  '#f0e941',
  '#a4f454',
  '#38e5e7',
  '#7f7edc',
  '#7f6589',
]
export const clamp = (value: number, low = 0, high = 1) => Math.max(low, Math.min(high, value))
export type HSB = { h: number; s: number; b: number }

// The picker turns the colour in Display P3. Doing those rotations directly
// in sRGB makes even familiar pairs (red/teal) visibly drift.
export function displayP3(color: string, extended?: RGB) {
  return toDisplayP3(matchingRGB(color, extended) ?? channels(color))
}
export function fromHex(color: string, extended?: RGB): HSB {
  const [r, g, b] = displayP3(color, extended).map((c) => clamp(c))
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b)
  const d = hi - lo
  const h = d < 1e-6 ? 0 : hi === r ? (g - b) / d : hi === g ? 2 + (b - r) / d : 4 + (r - g) / d
  return { h: (h * 60 + 360) % 360, s: hi ? d / hi : 0, b: hi }
}

function p3({ h, s, b }: HSB) {
  const channel = (i: number) => {
    const k = (i + (h % 360) / 60 + 6) % 6
    return linear(b * (1 - s * clamp(Math.min(k, 4 - k))))
  }
  return [5, 3, 1].map(channel)
}
export function toHex(hsb: HSB) {
  return hexColor(fromLinearP3(p3(hsb)))
}

export function angles(count: number, wheel: Theme['wheel']) {
  if (count <= 1) return [0]
  if (wheel === 'opposite') return count === 2 ? [0, 180] : [0, 150, 210]
  return count === 2 ? [0, 40] : [0, 40, -40]
}

export function arrangeFill(
  base: string,
  count: number,
  wheel: Theme['wheel'] = 'analogous',
  precise?: RGB,
): Pick<Theme, 'colors' | 'extended'> {
  if (!count) return { colors: [] }
  const first = matchingRGB(base, precise)
  const c = fromHex(base, first)
  const swatch = channels(base)
  const exact = !first || first.every((v, i) => v === swatch[i])
  const catalog = exact && wheel === 'analogous' ? paints[1].indexOf(base) : -1
  const extended = angles(count, wheel).map((rotation, i) => {
    if (!i) return first ?? swatch
    const raw = fromLinearP3(p3({ ...c, h: c.h + rotation }))
    if (i === 1 && catalog >= 0 && hexColor(raw) !== secondSwatches[catalog])
      return channels(secondSwatches[catalog])
    return raw
  })
  const colors = extended.map(hexColor)
  return first || count > 1 ? { colors, extended } : { colors }
}
export function arrange(base: string, count: number, wheel?: Theme['wheel']) {
  return arrangeFill(base, count, wheel).colors
}
export function padPoint(color: string, precise?: RGB) {
  const c = fromHex(color, precise)
  // Neutrals have no hue. Black sits at the centre and the recorded
  // #333333 knob lies 73 pt to the right. Keep brighter greys on that ray.
  if (c.s < 0.001) return { x: 170 + 147.5 * c.b ** 0.437, y: 170 }
  // Hue starts on the positive x axis. Screen y grows downward, so green
  // is below the horizontal through red and blue is above it.
  const rad = (c.h * Math.PI) / 180
  const radius = Math.min(160.2, (1 - c.s) * 178)
  return { x: 170 + Math.cos(rad) * radius, y: 170 + Math.sin(rad) * radius }
}
export function padColor(x: number, y: number, original: string, offset: number, precise?: RGB) {
  const h = ((Math.atan2(y - 170, x - 170) * 180) / Math.PI + 360 - offset) % 360
  const c = fromHex(original, precise)
  const srgb = fromLinearP3(
    p3({ h, s: clamp(1 - Math.hypot(x - 170, y - 170) / 178, 0.1), b: c.s < 0.001 ? 0.95 : c.b }),
  )
  return { hex: hexColor(srgb), srgb }
}
export function paletteAccent(color: string, precise?: RGB) {
  const c = fromHex(color, precise)
  return c.s < 0.1
    ? '#1c25ff'
    : toHex({ ...c, s: Math.max(0.77, c.s), b: clamp(c.b * 0.76, 0.48, 0.88) })
}

// These colors deliberately keep the adjusted P3 components as the RGB fill.
// Converting them back through toHex() changes the light/dark threshold.
export function toastColors(colors: string[], extended?: RGB[]) {
  const moved = (colors.length ? colors : ['#666789']).map((hex, i) => {
    const hsv = fromHex(hex, extended?.[i])
    const light = hsv.b * (1 - hsv.s / 2)
    const sat = light === 0 || light === 1 ? 0 : (hsv.b - light) / Math.min(light, 1 - light)
    const s = clamp(sat + (sat < 0.1 ? 0 : sat < 0.3 ? 0.4 : sat < 0.7 ? 0.2 : 0))
    const l = clamp(
      light +
        (light < 0.1
          ? sat < 0.2
            ? 0.3
            : 0.15
          : light < 0.45 || light > 0.95
            ? -0.05
            : light < 0.8
              ? 0.1
              : -0.25),
    )
    return [0, 8, 4].map((i) => {
      const k = (i + hsv.h / 30) % 12
      return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    })
  })
  const avg = [0, 1, 2].map((i) => moved.reduce((sum, c) => sum + c[i], 0) / moved.length)
  const dark = (Math.max(...avg) + Math.min(...avg)) / 2 < 0.45
  return { dark, rgb: avg.map((c) => Math.round(c * 255)).join(' ') }
}

type PrimaryPalette = NonNullable<Theme['palette']>

// Fixed reference for Arc's colorless space. Its four blue tones cannot
// all be derived from a single visible background color.
const systemPalette: PrimaryPalette = {
  shadedDark: '#1f2aff',
  shaded: '#2f39ff',
  midTone: '#8389ff',
  tintedLight: '#ecedff',
  extended: {
    shadedDark: [31 / 255, 42 / 255, 262 / 255],
    shaded: [47 / 255, 57 / 255, 261 / 255],
    midTone: [131 / 255, 137 / 255, 259 / 255],
    tintedLight: [236 / 255, 237 / 255, 256 / 255],
  },
}
const palettes = new Map<string, PrimaryPalette>()
export function primaryPalette(color?: string, precise?: RGB): PrimaryPalette {
  if (!color || /^#(?:01021f|010220|c8caff)$/i.test(color)) return systemPalette
  const source = matchingRGB(color, precise) ?? channels(color)
  const key = source.join(',')
  const saved = palettes.get(key)
  if (saved) return saved
  const { h, s, b } = fromHex(color, source)
  const l = b * (1 - s / 2)
  const sat = l <= 0 || l >= 1 ? 0 : (b - l) / Math.min(l, 1 - l)
  function at(level: number) {
    const value = level + sat * Math.min(level, 1 - level)
    return { h, s: value ? 2 * (1 - level / value) : 0, b: value }
  }
  // Preserve Display P3 hue and HSL saturation. Search the linear-light
  // luminance, not the average of the three gamma-encoded channels.
  function luminance(level: number) {
    const v = at(level)
    const [r, g, b] = p3(v)
    return 0.22897456 * r + 0.69173852 * g + 0.07928691 * b
  }
  const original = luminance(l)
  function bound(low: number, high: number) {
    const target = clamp(original, low, high)
    if (target === original) return source
    let left = 0,
      right = 1
    for (let i = 0; i < 18; i++) {
      const mid = (left + right) / 2
      if (luminance(mid) < target) left = mid
      else right = mid
    }
    return fromLinearP3(p3(at((left + right) / 2)))
  }
  const extended = {
    shadedDark: bound(0, 0.096),
    shaded: bound(0, 0.495),
    midTone: bound(0.306, 0.495),
    tintedLight: bound(0.86, 1),
  }
  const result = {
    shadedDark: hexColor(extended.shadedDark),
    shaded: hexColor(extended.shaded),
    midTone: hexColor(extended.midTone),
    tintedLight: hexColor(extended.tintedLight),
    extended,
  }
  if (palettes.size >= 128) palettes.delete(palettes.keys().next().value!)
  palettes.set(key, result)
  return result
}
