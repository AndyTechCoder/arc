import type { Theme } from './types'
import { primaryPalette } from './colors'

function preset(colors: string[], accent: string, angle = 145, grain = 0.15, intensity = 0.85): Theme {
  return { colors, accent, angle, grain, intensity, appearance: 'auto' }
}

export const THEMES = {
  Lilac: preset(['#b4c5ff', '#dab9f7', '#ffc9ce'], '#6341cb', 150, 0.16, 0.79),
  Sky: preset(['#71b2ff', '#afd9ff'], '#155cb6', 120),
  Graphite: preset(['#e5e5e8'], '#6435c9', 0, 0, 1),
  Apricot: preset(['#f9bc38', '#ff8354', '#ed496d'], '#a73323', 158, 0.09, 1),
  Rose: preset(['#ffd2cb', '#f19db3', '#c69cef'], '#ac235f', 136),
  Meadow: preset(['#d8f1a6', '#79d5ba', '#68badc'], '#086956', 138),
  Sand: preset(['#f6edda', '#dec5a0'], '#825329', 145, 0.21),
  Dusk: preset(['#97e0f2', '#a497ef', '#ed80ac'], '#5734ba', 30),
  Periwinkle: preset(['#c5c4e0', '#a7c9f8'], '#424fc1', 180),
  Peach: preset(['#ffc4ab', '#ffb8cc'], '#b13e61'),
  Citrus: preset(['#f6d266', '#fce884', '#afecaa'], '#776100', 40),
  Frost: preset(['#d7e6f7', '#e3f5ff', '#ded6ea'], '#416ab2', 45),
} satisfies Record<string, Theme>

export const themeList = Object.values(THEMES)
export const cloneTheme = (theme: Theme): Theme => ({
  ...theme,
  colors: [...theme.colors],
  ...(theme.darkFill ? { darkFill: { ...theme.darkFill, colors: [...theme.darkFill.colors] } } : {}),
  ...(theme.palette ? { palette: { ...theme.palette } } : {}),
})

function hex(rgb: number[]) {
  return (
    '#' +
    rgb
      .map((channel) =>
        Math.max(0, Math.min(255, Math.round(channel)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  )
}

function rgb(color: string) {
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
}

function mix(a: string, b: string, weight: number) {
  const right = rgb(b)
  return hex(rgb(a).map((channel, i) => channel * (1 - weight) + right[i] * weight))
}

export function themeValues(source: Theme, isDark: boolean) {
  const dark = source.appearance === 'auto' ? isDark : source.appearance === 'dark'
  const theme = dark && source.darkFill ? { ...source, ...source.darkFill } : source
  const base = dark ? '#1e1d21' : '#ededef'
  const raw = theme.colors.length ? theme.colors : dark ? ['#01021f', '#100625'] : ['#b4c5ff', '#dab9f7']
  const colors = raw.map((c) => {
    if (raw.length === 1) return mix(dark ? '#9c9b9d' : '#ededee', c, 0.68 * theme.intensity + 0.18)
    if (dark && theme.appearance === 'auto' && !theme.wheel) return mix(base, c, theme.intensity * 0.34)
    return mix(dark ? '#5e5e5e' : '#ededef', c, theme.intensity)
  })
  const fills = colors.length > 1 ? colors : [colors[0], colors[0]]
  const avg =
    colors.reduce(
      (s, color) => s + rgb(color).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0),
      0,
    ) / colors.length
  const lightInk = avg < 142
  const tones = theme.palette ?? primaryPalette(theme.colors[0])
  const accent = lightInk ? mix(theme.accent, '#ffffff', 0.56) : theme.accent
  return {
    dark,
    lightInk,
    style: {
      '--gradient': 'linear-gradient(' + theme.angle + 'deg in oklab,' + fills.join(',') + ' 76%)',
      '--base': colors[0],
      '--grain': theme.grain * 0.35,
      '--tone-deep': tones.shadedDark,
      '--tone-dim': tones.shaded,
      '--tone-mid': tones.midTone,
      '--tone-light': tones.tintedLight,
      '--accent': accent,
      '--tint': theme.accent,
      '--ink': lightInk ? '#fcfcff' : mix('#070611', theme.accent, 0.08),
      '--rgb': lightInk ? '255 255 255' : '0 0 0',
    },
  }
}
