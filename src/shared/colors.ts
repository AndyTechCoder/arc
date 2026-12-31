import type { RGB, Theme } from './types'
import { channels, fromLinearP3, gamma, hexColor, linear, matchingRGB, toDisplayP3 } from './gamut'

// Arc 1.178.2's picker has three source color spaces. Keep the
// unrounded channels through rotations and tone generation. The second
// page starts with the same nine swatches as the first.
function p3Swatch(...rgb: RGB) {
  return fromLinearP3(rgb.map((v) => linear(Math.fround(v))))
}
function srgbSwatch(...rgb: RGB) {
  return rgb.map(Math.fround) as RGB
}
const brand = [
  srgbSwatch(0.95, 0.918, 0.894),
  srgbSwatch(0.95, 0.608, 0.733),
  srgbSwatch(0.651, 0.447, 0.616),
  srgbSwatch(0.949, 0.369, 0.42),
  // Only the orange swatch is encoded in linear sRGB.
  srgbSwatch(1, 0.235, 0.097).map(gamma) as RGB,
  p3Swatch(0.95, 0.84, 0.428),
  p3Swatch(0.451, 0.897, 0.612),
  p3Swatch(0.496, 0.721, 0.838),
  p3Swatch(0.401, 0.404, 0.527),
]
const swatches = [
  brand,
  brand,
  [
    p3Swatch(0.994, 0.984, 0.981),
    p3Swatch(0.985, 0.917, 0.951),
    p3Swatch(0.924, 0.825, 0.918),
    p3Swatch(0.968, 0.804, 0.822),
    p3Swatch(0.98, 0.882, 0.834),
    p3Swatch(0.996, 0.977, 0.906),
    p3Swatch(0.894, 0.988, 0.926),
    p3Swatch(0.88, 0.95, 0.984),
    p3Swatch(0.774, 0.776, 0.888),
  ],
  [
    p3Swatch(0.294, 0.231, 0.345),
    p3Swatch(0.384, 0.22, 0.337),
    p3Swatch(0.522, 0.267, 0.267),
    p3Swatch(0.655, 0.439, 0.282),
    p3Swatch(0.82, 0.706, 0.416),
    p3Swatch(0.804, 0.8, 0.659),
    p3Swatch(0.518, 0.659, 0.522),
    p3Swatch(0.204, 0.376, 0.294),
    p3Swatch(0.176, 0.267, 0.408),
  ],
  [1, 0.9, 0.8, 0.7, 0.5, 0.4, 0.2, 0.1, 0].map((v) => srgbSwatch(v, v, v)),
]
export const paints = swatches.map((row) => row.map(hexColor))
const swatchValues = new Map(swatches.flat().map((rgb) => [hexColor(rgb), rgb]))

// An exact color from an import or a drag always wins over a nearby
// preset. Earlier versions stored some presets as their hex value alone.
function preciseColor(hex: string, value?: RGB) {
  if (value) return matchingRGB(hex, value)
  const swatch = swatchValues.get(hex.toLowerCase())
  return swatch && ([...swatch] as RGB)
}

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
  const first = preciseColor(base, precise)
  const c = fromHex(base, first)
  const extended = angles(count, wheel).map((rotation, i) =>
    i ? fromLinearP3(p3({ ...c, h: c.h + rotation })) : (first ?? channels(base)),
  )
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
  const source = preciseColor(color, precise) ?? channels(color)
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
  // Arc advances HSL lightness by one percentage point from the
  // original value, preserving its fractional part. Its thresholds use
  // the sRGB luminance coefficients on linear Display P3 channels.
  function luminance(rgb: number[]) {
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  }
  const original = luminance(p3(at(l)))
  function step(target: number, direction: -1 | 1) {
    if ((original - target) * direction >= 0) return source
    const sample = (n: number) => p3(at(clamp(l + (direction * n) / 100)))
    // Find the first whole step that crosses the threshold.
    let low = 1,
      high = 100
    while (low < high) {
      const n = Math.floor((low + high) / 2)
      if ((luminance(sample(n)) - target) * direction < 0) low = n + 1
      else high = n
    }
    return fromLinearP3(sample(low))
  }
  const shaded = step(0.5, -1)
  const extended = {
    shadedDark: step(0.1, -1),
    shaded,
    midTone: original < 0.3 ? step(0.3, 1) : shaded,
    tintedLight: step(0.85, 1),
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
