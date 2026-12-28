import { spaceTexture } from './themes'
import { macSymbolName, symbolName } from './symbols'
import type { RGB, Theme, ThemeFill, ThemeTone } from './types'
import {
  fromLinearP3,
  hexColor,
  linear,
  matchingRGB,
  readRGB,
  readRGBA,
  semanticNames,
  type SemanticPalette,
} from './gamut'
import { normalise } from './splitLayout'
import { clamp, paletteAccent } from './colors'

// The macOS Codable representation alternates dictionary keys and values
// when the key type is not a native string (for example, a Space identifier).
export type Dict = Record<string, unknown>
export const dict = (value: unknown): Dict =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {}
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
export const string = (value: unknown) => (typeof value === 'string' ? value : '')
export const unwrap = (value: unknown) => dict(value)._0 ?? value
export type TabIconReader = (tab: Dict, ...ids: string[]) => string | undefined

// Swift stores custom icons and activity on the associated value.
// Older sidebars can hold those fields on the enclosing item instead.
export function sidebarDetail(data: Dict) {
  return dict(
    unwrap(
      data.tab ??
        data.list ??
        data.splitView ??
        data.easel ??
        data.arcDocument ??
        data.sharedObject ??
        data.welcomeToArc,
    ),
  )
}

// SidebarTab.MuteStatus has two cases, mute and allowAudio. Older
// exports also used a boolean or the past tense. Keep the saved page
// fields together when reading the older pageInfoWhenSaved record.
export function savedTab(tab: Dict) {
  const legacy = dict(unwrap(tab.pageInfoWhenSaved))
  const direct = tab.savedURL ?? tab.url
  const url = direct ?? legacy.url
  const title = tab.savedTitle ?? tab.title ?? (url === legacy.url ? legacy.title : undefined)
  const value = unwrap(tab.savedMuteStatus)
  const record = dict(value)
  const state = record.rawValue ?? value
  const muted =
    state === true ||
    state === 'mute' ||
    state === 'muted' ||
    ['mute', 'muted'].some((key) => {
      if (!Object.hasOwn(record, key)) return false
      const tag = record[key]
      return tag === true || (!!tag && typeof tag === 'object' && !Array.isArray(tag))
    })
  return { url, title, muted }
}

// Window-specific containers are not the regular sidebar. Swift encodes
// these tags either as strings or as enum keys with an associated value.
const windowKinds = new Set([
  'incognito',
  'private',
  'little',
  'littlearc',
  'littlebrowser',
  'standalone',
  'standalonesidebar',
  'peek',
])
export function windowContext(value: unknown) {
  if (value == null) return false
  const local = (key: string) => windowKinds.has(key.toLowerCase())
  const marked = (item: unknown) =>
    local(string(item)) || local(string(dict(item).rawValue)) || Object.keys(dict(item)).some(local)
  return marked(value) || marked(dict(value)._0)
}

export function pairs(value: unknown): [unknown, unknown][] {
  if (!Array.isArray(value)) return Object.entries(dict(value))
  const entries: [unknown, unknown][] = []
  for (let i = 0; i < value.length - 1; i += 2) entries.push([value[i], value[i + 1]])
  return entries
}
export function records(raw: unknown) {
  const result: Dict[] = []
  function insert(id: string, data: unknown) {
    const object = dict(data)
    if (typeof object.id === 'string') result.push(object)
    else if (id && Object.keys(object).length) result.push({ ...object, id })
  }
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const entry = raw[i]
      if (typeof entry === 'string' && typeof raw[i + 1] === 'object') insert(entry, raw[++i])
      else insert('', entry)
    }
  } else for (const [id, data] of Object.entries(dict(raw))) insert(id, data)
  return result
}
function unit(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? clamp(value) : fallback
}
function channels(raw: unknown) {
  const value = dict(unwrap(raw))
  const c = readRGB([value.red, value.green, value.blue])
  if (c && value.colorSpace === 'displayP3') return readRGB(fromLinearP3(c.map(linear)))
  return c
}
function components(raw: unknown) {
  if (unit(dict(unwrap(raw)).alpha, 1) === 0) return
  return channels(raw)
}
function color(raw: unknown) {
  const c = components(raw)
  return c && hexColor(c)
}

const slots: ThemeTone[] = ['shadedDark', 'shaded', 'midTone', 'tintedLight', 'darkHover', 'lightHover']
function palettePrecision(raw: Dict, expected?: Dict) {
  const extended: Partial<Record<ThemeTone, RGB>> = {}
  for (const name of slots) {
    const value = expected ? matchingRGB(string(expected[name]), raw[name]) : components(raw[name])
    if (value) extended[name] = value
  }
  return Object.keys(extended).length ? { extended } : {}
}
function hoverTone(raw: unknown) {
  const hover = dict(unwrap(raw)).hover
  const rgb = color(hover)
  if (!rgb) return
  const alpha = unit(dict(unwrap(hover)).alpha, 1)
  return (
    rgb +
    Math.round(alpha * 255)
      .toString(16)
      .padStart(2, '0')
  )
}
// Swift encodes raw enums as strings and associated values by case.
function enumCase(raw: unknown) {
  const value = unwrap(raw)
  if (typeof value === 'string') return value
  const obj = dict(value)
  const keys = Object.keys(obj)
  if (keys.length !== 1) return
  return keys[0] === 'rawValue' ? string(obj.rawValue) : keys[0]
}
function appearance(raw: unknown) {
  const mode = enumCase(raw)
  return mode === 'light' || mode === 'dark' ? mode : undefined
}

function readFill(raw: unknown): ThemeFill | undefined {
  const root = dict(unwrap(raw))
  const style = dict(unwrap(dict(root.style).color))
  const gradient = style.blendedGradient ?? root.blendedGradient
  const single = style.blendedSingleColor ?? root.blendedSingleColor
  const basic = style.basicColor ?? root.basicColor
  const plain = gradient == null && single == null && basic != null
  const value = dict(unwrap(gradient ?? single ?? basic))
  const extended = (gradient ? [...list(value.baseColors), ...list(value.overlayColors)] : [value.color])
    .map(plain ? channels : components)
    .filter((v): v is RGB => !!v)
    .slice(0, 3)
  const colors = extended.map(hexColor)
  if (!colors.length) return
  const wheel = enumCase(value.wheel)
  const modifiers = plain ? {} : dict(unwrap(value.modifiers))
  const overlay = spaceTexture(enumCase(modifiers.overlay))
  const material = enumCase(value.translucencyStyle)
  const alpha = unit(dict(unwrap(value.color)).alpha, 1)
  return {
    colors,
    extended,
    wheel: wheel === 'complimentary' || wheel === 'complementary' ? 'opposite' : 'analogous',
    angle: 135,
    ...(plain && { basicColor: true }),
    intensity: plain ? alpha : unit(modifiers.intensityFactor, 0.8),
    grain: unit(modifiers.noiseFactor, 0),
    ...(overlay && { overlay }),
    material: material === 'light' || material === 'auto' ? material : 'dark',
    contentAppearance: appearance(root.contentOverBackgroundAppearance),
    vibrant: typeof root.isVibrant === 'boolean' ? root.isVibrant : undefined,
    accent: paletteAccent(colors[0], extended[0]),
  }
}

function semanticPair(raw: unknown, local = false): Theme['semantic'] {
  const root = dict(unwrap(raw))
  const pair = dict(unwrap(root.appearanceBased ?? root))
  const result: NonNullable<Theme['semantic']> = {}
  for (const appearance of ['dark', 'light'] as const) {
    const fields = dict(unwrap(pair[appearance] ?? root.single))
    const tones: SemanticPalette = {}
    for (const key of semanticNames) {
      const value = fields[key]
      if (value === undefined) continue
      if (local) {
        const contents = readRGBA(value)
        if (contents) tones[key] = contents
      } else {
        const c = channels(value)
        if (c) tones[key] = [...c, unit(dict(unwrap(value)).alpha, 1)]
      }
    }
    if (Object.keys(tones).length) result[appearance] = tones
  }
  return Object.keys(result).length ? result : undefined
}

export function readArcTheme(raw: unknown): Theme | undefined {
  const window = dict(unwrap(raw))
  const background = dict(unwrap(window.background))
  const mode = unwrap(window.windowAppearance)
  const auto = dict(unwrap(background.appearanceBased))
  const light = readFill(auto.light)
  const darkFill = readFill(auto.dark)
  const fill =
    readFill(background.single) ?? light ?? darkFill ?? readFill(background) ?? readFill(window)
  if (!fill) return
  const palette = dict(unwrap(window.primaryColorPalette))
  const semantic = dict(unwrap(window.semanticColorPalette))
  const pair = dict(unwrap(semantic.appearanceBased ?? semantic))
  const darkHover = hoverTone(pair.dark ?? semantic.single)
  const lightHover = hoverTone(pair.light ?? semantic.single)
  const precision = palettePrecision({
    ...palette,
    darkHover: dict(unwrap(pair.dark ?? semantic.single)).hover,
    lightHover: dict(unwrap(pair.light ?? semantic.single)).hover,
  })
  const shadedDark = color(palette.shadedDark)
  const shaded = color(palette.shaded)
  const midTone = color(palette.midTone)
  const tintedLight = color(palette.tintedLight)
  return {
    ...fill,
    appearance: appearance(dict(mode).single ?? mode) ?? 'auto',
    darkFill: light ? darkFill : undefined,
    semantic: semanticPair(semantic),
    palette:
      shadedDark && shaded && midTone && tintedLight
        ? {
            shadedDark,
            shaded,
            midTone,
            tintedLight,
            ...precision,
            ...(darkHover && { darkHover }),
            ...(lightHover && { lightHover }),
          }
        : undefined,
  }
}

export function sidebarItemId(raw: unknown) {
  const value = unwrap(raw)
  if (value !== raw && Object.keys(dict(raw)).length !== 1) return ''
  if (typeof value !== 'string' && Object.keys(dict(value)).length !== 1) return ''
  const id = string(value) || string(dict(value).rawValue)
  return id && id.length <= 256 && !/[\p{Cc}\p{Bidi_Control}]/u.test(id) ? id : ''
}
export function splitLayout(raw: Dict, children: string[]) {
  const source = dict(unwrap(raw))
  const factors = new Map<string, unknown>()
  for (const [id, width] of pairs(source.itemWidthFactors)) factors.set(sidebarItemId(id), unwrap(width))
  const values = children.map((id) => {
    const value = factors.get(id)
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
      ? value
      : undefined
  })
  const explicit = values.reduce<number>((sum, x) => sum + (x ?? 0), 0)
  const omitted = values.filter((v) => v === undefined).length
  const remainder = omitted && explicit < 1 ? (1 - explicit) / omitted : 0
  // A saved zero is the minimum of an expanded split. Only absent
  // and malformed values should receive a share of the remainder.
  const filled = values.map((w) => w ?? remainder)
  const axis = unwrap(source.layoutOrientation ?? source.axis)
  const orientation = dict(axis).rawValue ?? axis
  return {
    vertical: orientation === 'vertical' || Object.hasOwn(dict(orientation), 'vertical'),
    weights: normalise(filled),
    focused: Math.max(0, children.indexOf(sidebarItemId(source.focusItemID))),
  }
}

// File imports never pass CSS fragments through to the Space renderer.
const hex = (value: unknown) =>
  typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? value : undefined
function localFill(raw: unknown): ThemeFill | undefined {
  const root = dict(raw)
  if (!Array.isArray(root.colors) || root.colors.length > 3) return
  const colors: string[] = []
  for (const item of root.colors) {
    const color = hex(item)
    if (!color) return
    colors.push(color)
  }
  const rawChannels = list(root.extended)
  const extended =
    rawChannels.length === colors.length && colors.length
      ? colors.map((color, i) => matchingRGB(color, rawChannels[i]))
      : undefined
  const { angle, wheel, material, vibrant, contentAppearance } = root
  const plain = colors.length === 1 && root.basicColor === true
  return {
    colors,
    ...(extended?.every((c): c is RGB => !!c) && { extended }),
    accent: hex(root.accent) ?? paletteAccent(colors[0] ?? '#1f2aff', extended?.[0]),
    angle: typeof angle === 'number' && Number.isFinite(angle) ? angle % 360 : 135,
    ...(plain && { basicColor: true }),
    intensity: unit(root.intensity, plain ? 1 : 0.8),
    grain: unit(root.grain, 0),
    ...(spaceTexture(root.overlay) && { overlay: spaceTexture(root.overlay) }),
    wheel: wheel === 'opposite' || wheel === 'analogous' ? wheel : undefined,
    material: material === 'light' || material === 'dark' || material === 'auto' ? material : undefined,
    contentAppearance:
      contentAppearance === 'light' || contentAppearance === 'dark' ? contentAppearance : undefined,
    vibrant: typeof vibrant === 'boolean' ? vibrant : undefined,
  }
}
export function readLocalTheme(raw: unknown): Theme | undefined {
  const root = dict(raw)
  const fill = localFill(raw)
  if (!fill) return
  const palette = dict(root.palette)
  const precision = palettePrecision(dict(palette.extended), palette)
  const shadedDark = hex(palette.shadedDark)
  const shaded = hex(palette.shaded)
  const midTone = hex(palette.midTone)
  const tintedLight = hex(palette.tintedLight)
  const swatch = (value: unknown) =>
    typeof value === 'string' && /^#[\da-f]{8}$/i.test(value) ? value : undefined
  const lightHover = swatch(palette.lightHover)
  const darkHover = swatch(palette.darkHover)
  return {
    ...fill,
    appearance: root.appearance === 'light' || root.appearance === 'dark' ? root.appearance : 'auto',
    darkFill: localFill(root.darkFill),
    semantic: semanticPair(root.semantic, true),
    palette:
      shadedDark && shaded && midTone && tintedLight
        ? {
            shadedDark,
            shaded,
            midTone,
            tintedLight,
            ...precision,
            ...(darkHover && { darkHover }),
            ...(lightHover && { lightHover }),
          }
        : undefined,
  }
}

export function iconFor(record: Dict) {
  const info = dict(unwrap(record.customInfo))
  const icon = dict(unwrap(info.iconType))
  const symbol = string(unwrap(icon.symbol))
  for (const rawName of [string(unwrap(icon.icon)), symbol]) {
    if (symbolName('symbol:' + rawName)) return 'symbol:' + rawName
  }
  const newer = string(unwrap(icon.emoji_v2)) || string(unwrap(icon.emoji))
  if (newer) return newer.slice(0, 32)
  if (
    typeof icon.emoji === 'number' &&
    Number.isInteger(icon.emoji) &&
    icon.emoji > 0 &&
    icon.emoji <= 0x10ffff
  )
    return String.fromCodePoint(icon.emoji)
  const named = 'symbol:sf:' + symbol
  return macSymbolName(named) ? named : ''
}
