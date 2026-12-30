import { Hct } from '@material/material-color-utilities'

// The integer variants are part of Chromium's on-disk BrowserColorVariant.
// Keep both parts. Blue/Cool grey and Rose/Pink each share a seed.
export interface SeedColor {
  seed: number
  variant: 1 | 2 | 3 | 4
}
export type ProfileColor = 'default' | 'gray' | SeedColor

const presets: [string, number, SeedColor['variant']][] = [
  ['Blue', 0x8cabe4, 1],
  ['Cool grey', 0x8cabe4, 2],
  ['Grey', 0x888888, 2],
  ['Aqua', 0x26a69a, 1],
  ['Green', 0x00ff00, 1],
  ['Viridian', 0x87ba81, 2],
  ['Citron', 0xfadf73, 1],
  ['Orange', 0xff8000, 1],
  ['Apricot', 0xfcdbc9, 2],
  ['Rose', 0xf3b2be, 1],
  ['Pink', 0xf3b2be, 2],
  ['Fuchsia', 0xff00ff, 1],
  ['Violet', 0xe5d5fc, 1],
]

export const profileColors: { name: string; color: ProfileColor }[] = [
  { name: 'Default color', color: 'default' },
  { name: 'Grey default color', color: 'gray' },
  ...presets.map(([name, seed, variant]) => ({ name, color: { seed, variant } })),
]
export function profileColorIndex(value: ProfileColor = 'default') {
  return profileColors.findIndex(
    ({ color }) =>
      color === value ||
      (typeof color === 'object' &&
        typeof value === 'object' &&
        color.seed === value.seed &&
        color.variant === value.variant),
  )
}

export function profileSeed(seed: unknown, variant: unknown): SeedColor | undefined {
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffff) return
  if (variant !== 1 && variant !== 2 && variant !== 3 && variant !== 4) return
  return { seed, variant }
}

const rgbHex = (rgb: number) => '#' + (rgb & 0xffffff).toString(16).padStart(6, '0')

// A half-turn down in HSL lightness with the original hue and saturation.
// The highlight is the light tone 90, so min + max is greater than 255.
function portraitStroke(fill: number) {
  const channels = [(fill >> 16) & 255, (fill >> 8) & 255, fill & 255]
  const max = Math.max(...channels),
    min = Math.min(...channels)
  const scale = (max + min - 255) / (510 - max - min)
  return rgbHex(channels.reduce((rgb, c) => rgb * 256 + Math.round((c - min + 255 - max) * scale), 0))
}

function rotation(hue: number, limits: number[], angles: number[]) {
  return angles[limits.findIndex((limit) => limit >= hue)]
}

// Chromium ui/color/dynamic_color/palette_factory.cc and
// chrome/browser/ui/profiles/profile_colors_util.cc, version 156.
export function profilePalette(color: ProfileColor, dark: boolean) {
  if (typeof color === 'string') {
    const gray = color === 'gray'
    if (dark)
      return {
        fill: '#1f2020',
        stroke: '#c7c7c7',
        top: gray ? '#474747' : '#0842a0',
        left: '#a8c7fa',
        right: '#757575',
      }
    const fill = gray ? '#e3e3e3' : '#d3e3fd'
    return { fill, stroke: gray ? '#646464' : '#0952c8', top: fill, left: '#0b57d0', right: '#c7c7c7' }
  }
  const { seed, variant } = color
  const hue = Hct.fromInt(0xff000000 + seed).hue
  let mainHue = hue,
    secondaryHue = hue,
    primaryChroma = 40,
    secondaryChroma = 16
  if (variant === 2) {
    primaryChroma = hue > 260 && hue <= 315 ? 20 : 12
    secondaryChroma = 8
  } else if (variant === 3) {
    primaryChroma = 200
    secondaryChroma = 24
    secondaryHue += rotation(
      hue,
      [0, 41, 61, 101, 131, 181, 251, 301, 360],
      [18, 15, 10, 12, 15, 18, 15, 12, 12],
    )
  } else if (variant === 4) {
    mainHue -= 90
    secondaryChroma = 24
    secondaryHue += rotation(
      hue,
      [0, 21, 51, 121, 151, 191, 271, 321, 360],
      [45, 95, 45, 20, 45, 90, 45, 45, 45],
    )
  }
  const primary = (tone: number) => rgbHex(Hct.from(mainHue, primaryChroma, tone).toInt())
  const secondary = (tone: number) => Hct.from(secondaryHue, secondaryChroma, tone).toInt()
  const fill = secondary(dark ? 12 : 90)
  return {
    fill: rgbHex(fill),
    stroke: dark ? rgbHex(secondary(80)) : portraitStroke(fill),
    top: primary(dark ? 30 : 90),
    left: primary(dark ? 80 : 40),
    right: dark ? rgbHex(secondary(50)) : primary(80),
  }
}

// cr-hue-slider selects a full-saturation color at 50% lightness.
export function hueColor(degrees: number): SeedColor {
  const hue = Math.max(0, Math.min(359, degrees)) / 60
  const channel = (start: number) => {
    const k = (start + hue) % 6
    return Math.round(255 * Math.min(1, Math.max(0, 2 - k, k - 4)))
  }
  return { seed: channel(0) * 65536 + channel(4) * 256 + channel(2), variant: 1 }
}
export function seedHue({ seed }: SeedColor) {
  const r = (seed >> 16) & 255,
    g = (seed >> 8) & 255,
    b = seed & 255
  const max = Math.max(r, g, b),
    delta = max - Math.min(r, g, b)
  if (delta === 0) return 0
  const h = max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  return Math.min(359, Math.round((h * 60 + 360) % 360))
}
