import type { RGB, Theme, ThemeTone } from './types'

// The sRGB transfer function is reflected about zero for extended colors.
// In particular, a negative channel does not always use the linear segment.
export function linear(v: number) {
  const a = Math.abs(v)
  return a <= 0.04045 ? v / 12.92 : Math.sign(v) * ((a + 0.055) / 1.055) ** 2.4
}
export function gamma(v: number) {
  const a = Math.abs(v)
  return a <= 0.0031308 ? v * 12.92 : Math.sign(v) * (1.055 * a ** (1 / 2.4) - 0.055)
}
export function channels(hex: string): RGB {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as RGB
}
export function hexColor(c: RGB) {
  return (
    '#' +
    c
      .map((v) =>
        Math.round(Math.max(0, Math.min(1, v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}
export const outsideSRGB = (components: RGB) => components.some((v) => v < 0 || v > 1)

export function toDisplayP3(c: RGB): RGB {
  const x = linear(c[0]),
    y = linear(c[1]),
    z = linear(c[2])
  return [
    gamma(0.8224619687 * x + 0.1775380313 * y),
    gamma(0.03319419885 * x + 0.96680580115 * y),
    gamma(0.0170826307 * x + 0.0723974407 * y + 0.9105199286 * z),
  ]
}
export function fromLinearP3([x, y, z]: number[]): RGB {
  return [
    1.2249401763 * x - 0.2249401763 * y,
    -0.04205695471 * x + 1.04205695471 * y,
    -0.01963755459 * x - 0.07863604555 * y + 1.09827360014 * z,
  ].map(gamma) as RGB
}

// Optional numeric precision travels alongside a normal six-digit color
// so old sidebar files and readers still work. Reject stale components
// after an edit and never insert arbitrary imported text in a color().
export function readRGB(raw: unknown): RGB | undefined {
  if (
    Array.isArray(raw) &&
    raw.length === 3 &&
    [raw[0], raw[1], raw[2]].every((v) => Number.isFinite(v) && v >= -1 && v <= 2)
  )
    return [raw[0], raw[1], raw[2]]
  return undefined
}
export function matchingRGB(hex: string, raw: unknown) {
  const c = readRGB(raw)
  return c && hexColor(c) === hex.slice(0, 7).toLowerCase() ? c : undefined
}

export function cssRGB(c: RGB, opacity = 1) {
  const values = c.map((channel) => Number(channel.toFixed(8))).join(' ')
  return 'color(srgb ' + values + (opacity === 1 ? '' : ' / ' + opacity) + ')'
}
export function displayColor(hex: string, extended?: RGB) {
  const c = matchingRGB(hex, extended)
  if (!c || !outsideSRGB(c)) return hex
  return cssRGB(c, hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1)
}
export function toneColor(
  tones: NonNullable<Theme['palette']>,
  name: Exclude<ThemeTone, 'lightHover' | 'darkHover'>,
) {
  return displayColor(tones[name], tones.extended?.[name])
}

export function savedHover(tones: NonNullable<Theme['palette']>, dark: boolean) {
  const saved = dark ? tones.darkHover : tones.lightHover
  return saved && /^#[0-9a-f]{8}$/i.test(saved) ? saved : undefined
}

export const semanticNames = [
  'title',
  'subtitle',
  'background',
  'backgroundExtra',
  'foregroundPrimary',
  'foregroundSecondary',
  'foregroundTertiary',
  'focus',
  'hover',
  'cutoutColor',
  'maxContrastColor',
  'minContrastColor',
] as const
export type SemanticName = (typeof semanticNames)[number]
export type RGBA = [number, number, number, number]
export type SemanticPalette = Partial<Record<SemanticName, RGBA>>
export function readRGBA(raw: unknown): RGBA | undefined {
  if (!Array.isArray(raw) || raw.length !== 4) return
  const rgb = readRGB(raw.slice(0, 3))
  const alpha = raw[3]
  return rgb && Number.isFinite(alpha) && alpha >= 0 && alpha <= 1 ? [...rgb, alpha] : undefined
}
export function semanticColor(
  theme: Theme,
  dark: boolean,
  slot: SemanticName,
  format: 'css' | 'hex' = 'css',
) {
  const source = theme.semantic?.[dark ? 'dark' : 'light']?.[slot]
  const rgba = readRGBA(source)
  if (!rgba) return
  const [r, g, b, opacity] = rgba
  if (format === 'css') return cssRGB([r, g, b], opacity)
  return (
    hexColor([r, g, b]) +
    Math.round(opacity * 255)
      .toString(16)
      .padStart(2, '0')
  )
}
