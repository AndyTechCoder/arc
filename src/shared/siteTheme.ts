import type { Appearance, ID, RGB, Theme, Workspace } from './types'
import { findPage, locate } from './workspace'
import { primaryPalette } from './colors'
import {
  channels,
  cssRGB,
  displayColor,
  hexColor,
  matchingRGB,
  outsideSRGB,
  savedHover,
  semanticColor,
  semanticNames,
  toneColor,
} from './gamut'

type Tones = NonNullable<Theme['palette']>

// The default blue that Arc exposes in page CSS differs slightly from
// its wide-gamut sidebar fill when expressed in 8-bit color channels.
const webBlue: Tones = {
  shadedDark: '#212afb',
  shaded: '#3139fb',
  midTone: '#8489fb',
  tintedLight: '#ecedfe',
}
const valid = (color: string) => /^#[0-9a-f]{6}$/i.test(color)
type Format = 'css' | 'hex'

function mixTone(
  tones: Tones,
  slot: 'shadedDark' | 'tintedLight',
  amount: number,
  backdrop: 0 | 1,
  format: Format,
  alpha = 1,
) {
  const rgb = matchingRGB(tones[slot], tones.extended?.[slot]) ?? channels(tones[slot])
  const mix = rgb.map((v) => backdrop + amount * (v - backdrop)) as RGB
  if (format === 'css' && (alpha !== 1 || outsideSRGB(mix))) return cssRGB(mix, alpha)
  return (
    hexColor(mix) +
    (alpha === 1
      ? ''
      : Math.round(255 * alpha)
          .toString(16)
          .padStart(2, '0'))
  )
}

// Dark overlays combine a translucent layer of the deep tone with
// translucent white behind it. Normalize by their combined opacity
// before rounding any channel or limiting it to a display gamut.
export function hoverColor(tones: Tones, dark: boolean, format: Format = 'hex') {
  const saved = savedHover(tones, dark)
  if (saved)
    return format === 'hex'
      ? saved
      : displayColor(saved, tones.extended?.[dark ? 'darkHover' : 'lightHover'])
  return dark
    ? mixTone(tones, 'shadedDark', 0.35 / 0.48, 1, format, 0.48)
    : mixTone(tones, 'shadedDark', 0.2, 1, format)
}

export function siteColors(tones: Tones, dark: boolean, format: Format = 'hex') {
  const color = (key: 'shadedDark' | 'tintedLight' | 'shaded' | 'midTone') =>
    format === 'css' ? toneColor(tones, key) : tones[key]
  const ink = (amount: number) => mixTone(tones, 'shadedDark', amount, 0, format)
  const paper = (amount: number) => mixTone(tones, 'shadedDark', amount, 1, format)
  const pale = color('tintedLight')
  const deep = color('shadedDark')
  const max = dark ? pale : deep
  const min = dark ? deep : pale
  return {
    title: dark ? paper(0.15) : ink(0.3),
    subtitle: dark ? mixTone(tones, 'tintedLight', 0.5, 0, format) : paper(0.4),
    background: dark ? ink(0.3) : paper(0.1),
    backgroundExtra: dark ? ink(0.15) : paper(0.01),
    foregroundPrimary: dark ? pale : color('shaded'),
    foregroundSecondary: color('midTone'),
    foregroundTertiary: dark ? color('shaded') : pale,
    focus: dark ? mixTone(tones, 'shadedDark', 0.65 / 0.8075, 1, format, 0.8075) : paper(0.5),
    hover: hoverColor(tones, dark, format),
    cutoutColor: min,
    maxContrastColor: max,
    minContrastColor: min,
    // Preserve values measured by getComputedStyle on the original
    // default theme, which quantizes differently from the saved palette.
    ...(dark && tones === webBlue
      ? { title: '#dedffd', backgroundExtra: '#050625', focus: '#4d54fbce', hover: '#5d64fb7a' }
      : {}),
  }
}

export function siteThemeCSS(theme: Theme, appearance: Appearance, systemDark: boolean) {
  const mode = theme.appearance === 'auto' ? appearance : theme.appearance
  const dark = mode === 'auto' ? systemDark : mode === 'dark'
  const pick = dark && theme.darkFill ? theme.darkFill : theme
  const stops = pick.colors.length
    ? pick.colors.slice(0, 3)
    : dark
      ? ['#01021f', '#1a001f']
      : ['#c8caff', '#ffe5e5']
  if (!stops.every(valid)) return ''
  const tones = /^#(?:01021f|010220|c8caff)$/i.test(stops[0])
    ? webBlue
    : (theme.palette ?? primaryPalette(stops[0], pick.extended?.[0]))
  if (![tones.shadedDark, tones.shaded, tones.midTone, tones.tintedLight].every(valid)) return ''
  const property = (name: string, value: string) =>
    '--arc-' + name + ': ' + value.toUpperCase().padEnd(9, 'F') + ';'
  const values = siteColors(tones, dark)
  const palette = semanticNames.map((name) =>
    property('palette-' + name, semanticColor(theme, dark, name, 'hex') ?? values[name]),
  )
  const gradient = stops.map((value, index) => property('background-gradient-color' + index, value))
  return ':root { ' + [...palette, ...gradient].join(' ') + ' }'
}

// Favorites follow the active Space of their Profile. Background pages
// stay in their own Space, including a Peek parked on an inactive tab.
export function pageTheme(data: Workspace, pageId: ID, profileId: ID, current: ID, owner?: ID) {
  if (data.settings.shareTheme !== true) return
  const tab = owner ?? findPage(data, pageId)?.tab.id
  const id = (tab && locate(data, tab, current)?.spaceId) || current
  return data.spaces.find((s) => s.id === id && s.profileId === profileId)?.theme
}
