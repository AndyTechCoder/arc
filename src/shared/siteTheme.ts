import type { Appearance, ID, Theme, Workspace } from './types'
import { findPage, locate } from './workspace'
import { primaryPalette } from './colors'
import { semanticColor, semanticNames } from './gamut'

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
const byte = (n: number) => Math.round(n).toString(16).padStart(2, '0')
function between(first: string, second: string, amount: number) {
  return (
    '#' +
    [1, 3, 5]
      .map((i) => {
        const x = parseInt(first.slice(i, i + 2), 16)
        const y = parseInt(second.slice(i, i + 2), 16)
        return byte(x + (y - x) * amount)
      })
      .join('')
  )
}

export function hoverColor(tones: Tones, dark: boolean) {
  const saved = dark ? tones.darkHover : tones.lightHover
  if (saved && /^#[0-9a-f]{8}$/i.test(saved)) return saved
  return dark
    ? between(tones.shadedDark, tones.tintedLight, 0.296) + '7a'
    : between('#ffffff', tones.shadedDark, 0.2)
}

export function siteColors(tones: Tones, dark: boolean) {
  const { shadedDark: deep, tintedLight: pale, shaded, midTone } = tones
  const ink = (amount: number) => between('#000000', deep, amount)
  const paper = (amount: number) => between('#ffffff', deep, amount)
  const max = dark ? pale : deep
  const min = dark ? deep : pale
  return {
    title: dark ? paper(0.15) : ink(0.3),
    subtitle: dark ? between('#000000', pale, 0.5) : paper(0.42),
    background: dark ? ink(0.3) : paper(0.1),
    backgroundExtra: dark ? ink(0.15) : paper(0.01),
    foregroundPrimary: dark ? pale : shaded,
    foregroundSecondary: midTone,
    foregroundTertiary: dark ? shaded : pale,
    focus: dark ? between(deep, pale, 0.215) + 'ce' : paper(0.52),
    hover: hoverColor(tones, dark),
    cutoutColor: min,
    maxContrastColor: max,
    minContrastColor: min,
    // These four measured channels round a level lower than the mix of
    // already-quantized primaries. Preserve Arc's known default readings.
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
