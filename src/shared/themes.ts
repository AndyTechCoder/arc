import type { RGB, Theme, ThemeFill } from './types'
import {
  semanticNames,
  readRGB,
  readRGBA,
  semanticColor,
  type SemanticPalette,
  channels as components,
  cssRGB,
  displayColor,
  hexColor,
  matchingRGB,
  savedHover,
  toneColor,
} from './gamut'
import { primaryPalette } from './colors'
import { threeColorGradient, twoColorGradient } from './themeGradient'

function preset(colors: string[], accent: string, angle = 145, grain = 0.15, intensity = 0.85): Theme {
  return { colors, accent, angle, grain, intensity, appearance: 'auto' }
}

export const incognitoBase = '#0e0f14'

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

export function spaceTexture(value: unknown) {
  if (value === 'denim' || value === 'tweed' || value === 'grain' || value === 'sand') return value
  return undefined
}

export function nextTexture(value: ThemeFill['overlay']) {
  const textures = ['grain', 'sand', 'denim', 'tweed'] as const
  return textures[(textures.indexOf(value ?? 'grain') + 1) % textures.length]
}

export function textureStyle(value: ThemeFill['overlay']) {
  switch (value) {
    case 'sand':
      return 'var(--sand-image)'
    case 'denim':
      return 'var(--denim-image)'
    case 'tweed':
      return 'var(--tweed-image)'
    default:
      return 'var(--space-grain-image)'
  }
}

const swatch = (value: string) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
function usableFill(fill: ThemeFill) {
  return (
    !!fill &&
    Array.isArray(fill.colors) &&
    fill.colors.length <= 3 &&
    fill.colors.every(swatch) &&
    swatch(fill.accent) &&
    Number.isFinite(fill.angle) &&
    [fill.intensity, fill.grain].every((x) => Number.isFinite(x) && x >= 0 && x <= 1) &&
    (fill.extended === undefined || (Array.isArray(fill.extended) && fill.extended.every(readRGB)))
  )
}

// The painter needs both appearances, and copying a Space also walks its
// high-precision color arrays. Check these before sending a tree to a window.
export function usableTheme(theme: Theme) {
  if (!usableFill(theme) || (theme.darkFill !== undefined && !usableFill(theme.darkFill))) return false
  if (!['auto', 'light', 'dark'].includes(theme.appearance)) return false
  const p = theme.palette
  if (p !== undefined) {
    if (!p || ![p.shadedDark, p.shaded, p.midTone, p.tintedLight].every(swatch)) return false
    for (const hover of [p.lightHover, p.darkHover])
      if (hover !== undefined && (typeof hover !== 'string' || !/^#[\da-f]{8}$/i.test(hover)))
        return false
    if (p.extended !== undefined && (!p.extended || !Object.values(p.extended).every(readRGB)))
      return false
  }
  for (const mode of ['light', 'dark'] as const) {
    const source = theme.semantic?.[mode]
    if (source && semanticNames.some((key) => source[key] !== undefined && !readRGBA(source[key])))
      return false
  }
  return true
}

function copiedFill(theme: ThemeFill) {
  return {
    ...theme,
    colors: [...theme.colors],
    ...(theme.extended && { extended: theme.extended.map((rgb): RGB => [...rgb]) }),
  }
}
export function cloneTheme(theme: Theme): Theme {
  const palette = theme.palette
  const semantic: Theme['semantic'] = {}
  for (const mode of ['light', 'dark'] as const) {
    const source = theme.semantic?.[mode]
    if (!source) continue
    const copy: SemanticPalette = {}
    for (const name of semanticNames) {
      const c = source[name]
      if (c) copy[name] = [...c]
    }
    semantic[mode] = copy
  }
  return {
    ...theme,
    ...copiedFill(theme),
    ...(theme.semantic && { semantic }),
    ...(theme.darkFill && { darkFill: copiedFill(theme.darkFill) }),
    ...(palette && {
      palette: {
        ...palette,
        ...(palette.extended && {
          extended: Object.fromEntries(
            Object.entries(palette.extended).map(([name, channels]) => [name, [...channels]]),
          ),
        }),
      },
    }),
  }
}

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

// An empty pad has no editable handles. Its two appearance-dependent
// backdrops are kept separate from the catalog of explicit Space colors.
export const emptyTheme: Theme = {
  colors: [],
  appearance: 'auto',
  angle: 135,
  grain: 0,
  intensity: 0.8,
  accent: '#1f2aff',
}
export const solidAlpha = (intensity: number) => 0.19 + 0.55 * Math.max(0, Math.min(intensity, 1))

type Environment = { systemDark?: boolean; focused?: boolean }
type Material = { floor: number; transmission: number }
const flat = (floor: number): Material => ({ floor, transmission: 0 })
export function themeGround(
  mode: 'light' | 'dark',
  single: boolean,
  dark: boolean,
  { systemDark = dark, focused = true }: Environment,
): Material {
  if (!focused) {
    if (!dark) return flat(252)
    if (!systemDark) return flat(207)
    if (mode === 'light') return flat(single ? 207 : 209)
    return flat(single ? 25 : 27.5)
  }
  if (!dark) return { floor: 166, transmission: 0.315 }
  // Keep the two-stop fit from the white and black gradient captures.
  if (mode === 'light')
    return single ? { floor: 64, transmission: 0.515 } : { floor: 63, transmission: 0.529 }
  if (single && systemDark) return { floor: 35, transmission: 0.35 }
  if (!single) return { floor: 40, transmission: 0.35 }
  return { floor: 63, transmission: 0.529 }
}

function blankGround(dark: boolean, focused = true) {
  // At 80% in Dark, 37% of this level shows through. On Light
  // half of it shows through. Keep the extra blue until compositing.
  if (dark) return flat(focused ? 96 : 24)
  return flat(focused ? 233 : 258)
}

function darkKey(key: string) {
  const channels = rgb(key)
  return Math.max(...channels) + Math.min(...channels) < 255
}
const inferred = (colors: string[]) => (darkKey(colors[0]) ? 'dark' : 'light')

// Express the ground as an intercept and slope so native glass, flat
// previews and the inactive state can use the same picked color.
export function materialColor(key: string, alpha: number, material: Material, backdrop: number) {
  return hexColor(materialChannels(components(key), alpha, material, backdrop))
}
function materialChannels(
  c: RGB,
  alpha: number,
  material: Material,
  backdrop: number,
  opacity = 1,
): RGB {
  const grey = (material.floor + material.transmission * backdrop) / 255
  return c.map((channel) => (alpha * channel + (1 - alpha) * grey) / opacity) as RGB
}

function gradient(colors: string[], angle: number) {
  const axis = angle + 'deg in oklab,'
  if (colors.length === 1) return 'linear-gradient(' + axis + colors[0] + ',' + colors[0] + ')'
  return 'linear-gradient(' + axis + colors.join(',') + ' 76%)'
}
const defaultLight = ['#c8caff', '#ffe5e5']
const defaultDark = ['#01021f', '#1a001f']
function matchesStops(fill: ThemeFill, stops: string[]) {
  return fill.colors.length === stops.length && fill.colors.every((c, i) => c.toLowerCase() === stops[i])
}

// Arc can also serialize its unpicked backdrop as an appearanceBased
// pair. Neither half represents editable dots. Keep both sets of precise
// channels, textures and palette entries intact for painting and undo.
function defaultPair(source: Theme) {
  return (
    !!source.darkFill &&
    (!source.palette || source.palette.midTone.toLowerCase() === '#8389ff') &&
    matchesStops(source, defaultLight) &&
    matchesStops(source.darkFill, defaultDark)
  )
}
export function themeStops(source: Theme, isDark: boolean) {
  const dark = source.appearance === 'auto' ? isDark : source.appearance === 'dark'
  const theme =
    dark && source.darkFill
      ? {
          // Only the appearance and palettes belong to the whole window.
          // Missing optional dark fields must stay absent after a restart.
          ...source.darkFill,
          appearance: source.appearance,
          darkFill: source.darkFill,
          palette: source.palette,
          semantic: source.semantic,
        }
      : source
  const empty = !theme.colors.length || defaultPair(source)
  const raw = theme.colors.length ? theme.colors : [...(dark ? defaultDark : defaultLight)]
  // An absent windowTheme stores no light setting. Its two slider
  // positions are 50% and 80% until the user supplies an explicit value.
  if (!dark && !source.darkFill && !theme.colors.length && theme.intensity === emptyTheme.intensity)
    return { dark, theme: { ...theme, intensity: 0.5 }, empty, raw }
  return { dark, theme, empty, raw }
}
export function themeValues(
  source: Theme,
  isDark: boolean,
  env: Environment & { surface?: 'window' | 'preview' | 'picker' } = {},
) {
  const { dark, theme, empty, raw } = themeStops(source, isDark)
  const precision = raw.map((hex, i) => matchingRGB(hex, theme.extended?.[i]))
  const keys = raw.map((hex, i) => precision[i] ?? components(hex))
  // A black swatch from the editor still uses light glass. Only the
  // content appearance controls which side of the ink palette it uses.
  const mode =
    theme.material === 'auto'
      ? dark
        ? 'dark'
        : 'light'
      : (theme.material ?? (theme.wheel || theme.vibrant ? 'light' : inferred(raw)))
  const basic = theme.basicColor === true && raw.length === 1
  const preset = !basic && !empty && !theme.wheel && theme.vibrant === undefined && !theme.material
  const glass = themeGround(mode, raw.length === 1, dark, env)
  // The unpicked backdrop is opaque. Arc's two halves change luminance
  // together with the window, without adding desktop transmission.
  const base = empty ? blankGround(dark, env.focused) : glass
  const alpha = basic || (empty && !dark) ? theme.intensity : solidAlpha(theme.intensity)
  // Keep the launch palettes' illustrated stops. Custom picks, including
  // pale colors on Dark, retain their own hue in either appearance.
  const samples = keys.map((c) => materialChannels(c, alpha, base, 127.5))
  const colors = preset
    ? raw.map((c) => {
        if (dark && theme.appearance === 'auto') return mix('#1e1d21', c, theme.intensity * 0.34)
        return mix(dark ? '#5e5e5e' : '#ededef', c, theme.intensity)
      })
    : samples.map(hexColor)
  // A background window loses the live wallpaper. Preserve the illustrated
  // palette by flattening its 11% of visible desktop over the inactive base.
  const inactivePreset = preset && env.focused === false
  if (inactivePreset) {
    const visibleMode = inferred(colors)
    const { floor } = themeGround(visibleMode, raw.length === 1, dark, env)
    const neutral = hex([floor, floor, floor])
    for (let i = 0; i < colors.length; i++) colors[i] = mix(colors[i], neutral, 0.11)
  }
  const opacity = preset ? (inactivePreset ? 1 : 0.89) : 1 - (1 - alpha) * base.transmission
  // Composite before clipping to display gamut. The window uses the same
  // stops as previews with the desktop contribution supplied by the OS.
  const painted = preset ? colors : samples.map((c, i) => (precision[i] ? cssRGB(c) : colors[i]))
  // On Light, the white material gets denser over pastel gradients.
  const lightness =
    colors.reduce((sum, value) => {
      const channels = rgb(value)
      return sum + (Math.min(...channels) + Math.max(...channels)) / 510
    }, 0) / colors.length
  const veil = empty && !dark ? 0.66 : Math.max(0.69, Math.min(0.8, 0.645 + 0.18 * lightness))
  const inkBase = colors[0]
  const lightInk = preset ? darkKey(inkBase) : (theme.contentAppearance ?? inferred(raw)) === 'dark'
  function fill(surface: Material, backdrop: number, opacity = 1, stops?: string[]) {
    if (preset) return gradient(colors, theme.angle)
    if (keys.length === 3 || (keys.length === 2 && !empty)) {
      const ground = materialChannels([0, 0, 0], alpha, surface, backdrop, opacity)[0]
      const draw = keys.length === 3 ? threeColorGradient : twoColorGradient
      return draw(keys, theme.angle, alpha / opacity, ground)
    }
    if (empty)
      return gradient(
        samples.map((v) => cssRGB(v)),
        theme.angle,
      )
    const ink =
      stops ??
      keys.map((c, i) => {
        const color = materialChannels(c, alpha, surface, backdrop, opacity)
        return precision[i] ? cssRGB(color) : hexColor(color)
      })
    return gradient(ink, theme.angle)
  }
  // The detached picker paints a tinted sheet over transparent glass.
  // Its controls need the palette, but none of the four window images.
  const windowFills = !env.surface || env.surface === 'window'
  const paper = env.surface === 'picker' ? 'none' : fill(base, 127.5, 1, painted)
  // A hidden sidebar floats above the page, independent of the desktop
  // material. Keep the opaque appearance for empty and inactive windows.
  const darkPanel = dark && !preset && !empty && (raw.length === 1 || lightInk)
  // A Space preview uses only the opaque gradient. Generating the other
  // three backdrops can mean encoding three more images per card.
  const floatingPaper = !windowFills
    ? 'var(--gradient)'
    : darkPanel
      ? fill(flat(env.focused === false ? 30 : 37), 0)
      : paper
  // Fitted over the blue page and red banner in the Arc #2276 capture.
  // At full intensity a neutral swatch admits 13% of the blurred page.
  const liveAlpha = darkPanel && env.focused !== false ? 1 - (1 - alpha) * 0.5 : 1
  const livePanel = windowFills && liveAlpha !== 1 ? fill(flat(16), 0, liveAlpha) : floatingPaper
  const tones =
    theme.palette ?? (empty ? primaryPalette() : primaryPalette(theme.colors[0], precision[0]))
  const hover = (dark: boolean) => {
    const saved = savedHover(tones, dark)
    return (
      semanticColor(theme, dark, 'hover') ??
      (saved && displayColor(saved, tones.extended?.[dark ? 'darkHover' : 'lightHover']))
    )
  }
  const lightHover = hover(false)
  // The unpicked Space's tooltip uses Arc's rendered default blue,
  // slightly different from its extended primary palette.
  const defaultTip = empty && !theme.palette
  // Developer Mode always uses the dark palette. Composite over black
  // before gamut mapping so out-of-range keys keep their full saturation.
  const focus = readRGBA(theme.semantic?.dark?.focus)
  const developerFill = focus && cssRGB([focus[0] * focus[3], focus[1] * focus[3], focus[2] * focus[3]])
  const accent = lightInk ? mix(theme.accent, '#ffffff', 0.56) : theme.accent
  // A Space's dark title is white with 15% of its deepest tone. The
  // light title uses 30% over black. Carry extended channels through the
  // mix, and let the saved semantic palette take precedence on import.
  const deep = matchingRGB(tones.shadedDark, tones.extended?.shadedDark) ?? components(tones.shadedDark)
  // Older illustrated neutral themes contain only the visible backdrop.
  // Keep the measured gray title for these instead of treating gray
  // wallpaper as a source of chromatic information.
  const neutral = preset && !theme.palette && lightInk && deep[0] === deep[1] && deep[1] === deep[2]
  const title =
    semanticColor(theme, lightInk, 'title') ??
    (neutral ? '#e0e0e0' : cssRGB(deep.map((v) => (lightInk ? 0.85 + 0.15 * v : 0.3 * v)) as RGB))
  return {
    dark,
    lightInk,
    style: {
      '--gradient': paper,
      '--floating-gradient': floatingPaper,
      '--floating-page': livePanel,
      '--floating-opacity': liveAlpha,
      '--window-fill': !windowFills ? 'var(--gradient)' : preset ? paper : fill(base, 0, opacity),
      '--window-opacity': opacity,
      '--empty-veil': Math.round(veil * 1000) / 1000,
      '--base': painted[0],
      '--key': displayColor(raw[0], precision[0]),
      '--link-fill': empty ? '#121212' : 'hsl(from var(--key) h s 6.5%)',
      '--space-texture': textureStyle(theme.overlay),
      '--space-texture-filter': lightInk ? 'invert(1)' : 'none',
      '--space-texture-blend': lightInk ? 'screen' : 'multiply',
      '--grain': theme.grain,
      '--tone-deep': toneColor(tones, 'shadedDark'),
      '--tone-dim': toneColor(tones, 'shaded'),
      '--tone-mid': toneColor(tones, 'midTone'),
      '--tone-light': toneColor(tones, 'tintedLight'),
      // Peek controls and menus use the application appearance, independent of the
      // foreground chosen for the sidebar and the page's toolbar.
      '--peek-paper':
        semanticColor(theme, isDark, isDark ? 'background' : 'backgroundExtra') ??
        (isDark
          ? 'color-mix(in srgb, var(--tone-deep) 30%, black)'
          : 'color-mix(in srgb, var(--tone-deep) 1%, white)'),
      '--peek-ink':
        semanticColor(theme, isDark, 'foregroundPrimary') ??
        (isDark ? 'var(--tone-light)' : 'var(--tone-dim)'),
      '--menu-paper': semanticColor(theme, isDark, 'backgroundExtra'),
      '--menu-secondary': semanticColor(theme, isDark, 'subtitle'),
      '--menu-highlight': isDark ? hover(true) : lightHover,
      // Tips follow the browser. The shortcut keys and the Profile
      // badge keep the light palette in both appearances.
      '--tip-paper':
        semanticColor(theme, isDark, 'background') ??
        (defaultTip ? (isDark ? '#0a0d4b' : '#e9eafe') : undefined),
      '--tip-text':
        semanticColor(theme, isDark, 'title') ??
        (defaultTip ? (isDark ? '#dedffd' : '#0a0d4b') : undefined),
      '--tip-cap': lightHover ?? (defaultTip ? '#d3d4fd' : undefined),
      '--tip-ink':
        semanticColor(theme, false, 'maxContrastColor') ?? (defaultTip ? '#212afb' : undefined),
      '--dev-surface': developerFill,
      '--dark-primary': semanticColor(theme, true, 'foregroundPrimary'),
      '--dev-secondary': semanticColor(theme, true, 'foregroundSecondary'),
      '--accent': accent,
      '--tint': theme.accent,
      '--tab-ink': title,
      '--ink': lightInk ? '#fcfcff' : mix('#070611', theme.accent, 0.08),
      '--rgb': lightInk ? '255 255 255' : '0 0 0',
    },
  }
}
