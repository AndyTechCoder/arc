import type { Boost, Workspace } from './types'
import { hostOf, secureWebOrigin, webURL } from './urls'

export function draftStyleOrigin(b: Boost | undefined, url: string) {
  if (!b?.styleDraft || hostOf(url) !== b.host || webURL(url)?.hostname !== b.styleDraft.host) return
  return secureWebOrigin(url)
}

// A reviewed personal sheet stays bound to its approved origin. It
// cannot become active as a side effect of previewing a draft.
export function styleForSite(b: Boost, origin: string) {
  if (b.styleDraft || (b.cssOrigin !== undefined && b.cssOrigin !== origin)) return ''
  return b.css
}

// A visual Boost treats the bare host and www as aliases. Imported code
// has no such equivalence. Approval must name an exact secure origin.
export function scriptOrigin(b: Boost | undefined, url: string) {
  const page = webURL(url)
  if (!b || !page || hostOf(url) !== b.host) return
  if (!b.scriptDraft) return page.origin
  if (page.hostname !== b.scriptDraft.host) return
  return secureWebOrigin(url)
}

export function activeBoost(data: Workspace, profileId: string | undefined, url: string) {
  if (!profileId || !data.settings.boosts || !data.boosts.length) return
  const host = hostOf(url)
  return data.boosts.find((b) => b.profileId === profileId && b.host === host && b.enabled)
}

// Arc's resting color handle sits 40 pt from the center of a 56 pt radius.
export const restingStrength = 40 / 56

export type Tint = Pick<
  Boost,
  'hue' | 'darkOffset' | 'brightness' | 'saturation' | 'contrast' | 'strength' | 'invert'
>

export function tintFor(b?: Boost): Tint | undefined {
  if (
    !b ||
    (!b.invert &&
      b.strength === undefined &&
      b.brightness === 100 &&
      b.saturation === 100 &&
      b.contrast === 100)
  )
    return
  const { hue, darkOffset, brightness, saturation, contrast, strength, invert } = b
  return { hue, darkOffset, brightness, saturation, contrast, strength, invert }
}
const clamp = (n: number) => Math.min(1, Math.max(0, n))
export function tintColor(css: string, tint: Tint) {
  const components = css.match(/[\d.]+/g)
  if (!css.startsWith('rgb') || !components || components.length < 3) return css
  const [r, g, b, a = 1] = components.map(Number)
  if (!a) return css
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    delta = max - min
  const light = (max + min) / 510
  const sat = delta ? delta / (255 * (1 - Math.abs(2 * light - 1))) : 0
  const angle =
    delta === 0 ? 0 : max === r ? (g - b) / delta : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  let l = tint.invert ? 1 - light : light
  let s = sat,
    h = angle * 60
  if (tint.strength !== undefined) {
    // Arc mixes the source and wheel in HSL. The 0–100 sliders use
    // twice their display value in existing workspaces and shared cards.
    const strength = Math.pow(clamp(tint.strength), 1.2)
    const preserve = clamp(tint.saturation / 200)
    const compress = strength * (1 - clamp(tint.contrast / 200))
    const shift = 0.4 * (clamp(tint.brightness / 200) - 0.5)
    h = tint.hue + (tint.darkOffset ?? 45) * (1 - l)
    s = strength * (1 - preserve) + sat * preserve
    l = clamp(0.4 * compress + shift + (1 - 0.6 * compress) * l)
  } else {
    // Older saved designs could adjust a page without switching on the wheel.
    s = clamp((s * tint.saturation) / 100)
    l = clamp(((((l - 0.5) * tint.contrast) / 100 + 0.5) * tint.brightness) / 100)
  }
  return 'hsl(' + h + ' ' + s * 100 + '% ' + l * 100 + '% / ' + a + ')'
}

// Arc 1.178.2 uses the system face, then nineteen specific Mac families.
// Keep a CSS fallback for each, without copying any platform fonts.
export const boostFonts = [
  ['System', '-apple-system, BlinkMacSystemFont, Arial, sans-serif'],
  ['Helvetica Neue', '"Helvetica Neue", Arial, sans-serif'],
  ['Avenir', 'Avenir, "Avenir Next", "Inter", sans-serif'],
  ['Futura', 'Futura, "Century Gothic", "Inter", sans-serif'],
  ['DIN Alternate', '"DIN Alternate", "Arial Narrow", "Inter Tight", sans-serif'],
  ['Arial Rounded MT Bold', '"Arial Rounded MT Bold", ui-rounded, sans-serif'],
  ['PT Mono', '"PT Mono", Menlo, monospace'],
  ['Courier', 'Courier, "Courier New", monospace'],
  ['Times New Roman', '"Times New Roman", serif'],
  ['Charter', 'Charter, Georgia, serif'],
  ['Baskerville', 'Baskerville, "Times New Roman", serif'],
  ['Hoefler Text', '"Hoefler Text", Georgia, serif'],
  ['Palatino', 'Palatino, "Palatino Linotype", serif'],
  ['Chalkboard', 'Chalkboard, "Chalkboard SE", cursive'],
  ['SignPainter', 'SignPainter, "SignPainter-HouseScript", cursive'],
  ['Snell Roundhand', '"Snell Roundhand", cursive'],
  ['Papyrus', 'Papyrus, fantasy'],
  ['Apple Chancery', '"Apple Chancery", cursive'],
  ['Luminari', 'Luminari, fantasy'],
  ['Wingdings', 'Wingdings, "Zapf Dingbats", fantasy'],
] as const
// An older Boost may refer to a local family outside the current grid.
// Keep exactly one quoted name, never a CSS rule, URL or font download.
export function extraFamily(font: string) {
  return /^"([\p{L}\p{N}][\p{L}\p{M}\p{N} ._'-]{0,95})"$/u.exec(font)?.[1]
}
// Older and shared designs can store intermediate sizes even though
// the Mac editor only cycles through five values.
export const boostSizes = [60, 70, 80, 90, 100, 110, 120, 125, 130, 150, 175, 200]
export const sizeCycle = [100, 110, 125, 150, 90] as const
export const caseCycle = ['none', 'uppercase', 'lowercase', 'capitalize'] as const
export const caseLabels = { none: 'Case', uppercase: 'AA', lowercase: 'aa', capitalize: 'Aa' }

export function nextSize(value: number) {
  return sizeCycle[(sizeCycle.findIndex((size) => size === value) + 1) % sizeCycle.length]
}

export function nextCase(value: Boost['case']) {
  return caseCycle[(caseCycle.indexOf(value) + 1) % caseCycle.length]
}

export const neutralBoostColors = {
  hue: 0,
  darkOffset: undefined,
  strength: undefined,
  saturation: 100,
  brightness: 100,
  contrast: 100,
  invert: false,
}

export function originalBoostEdits() {
  return {
    ...neutralBoostColors,
    font: '',
    size: 100,
    case: 'none' as const,
    hidden: [] as string[],
    css: '',
    js: '',
    jsEnabled: false,
    jsOrigin: undefined,
    scriptDraft: undefined,
    styleDraft: undefined,
    cssOrigin: undefined,
  }
}

export function hasBoostEdits(b: Boost) {
  return !!(
    tintFor(b) ||
    b.hidden.length ||
    b.css ||
    b.js ||
    b.scriptDraft ||
    b.styleDraft ||
    b.font ||
    b.size !== 100 ||
    b.case !== 'none'
  )
}

// Only return visual controls. Site code, Zaps, activation and the
// attribution of a shared design must survive a Shuffle and its undo.
export function shuffleBoost(random = Math.random) {
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)]
  // The wheel displays half the stored value. Stay in the middle half
  // of each slider’s travel to keep text readable after a random change.
  const slider = () => 2 * (25 + Math.floor(random() * 51))
  return {
    hue: random() * 360,
    strength: 0.15 + random() * 0.8,
    darkOffset: random() * 360 - 180,
    invert: random() < 0.5,
    saturation: slider(),
    brightness: slider(),
    contrast: slider(),
    font: pick(boostFonts)[1],
    case: pick(caseCycle),
    size: pick(sizeCycle),
  }
}

// A Profile can keep more than one design for a site. The paint pipeline
// renders one design, so all activation paths must agree on which one.
export function setBoostEnabled(data: Workspace, id: string, enabled: boolean) {
  const target = data.boosts.find((b) => b.id === id)
  if (!target) return
  target.enabled = enabled
  if (!enabled) return
  for (const other of data.boosts) {
    if (
      other.id !== target.id &&
      other.profileId === target.profileId &&
      other.host === target.host &&
      other.enabled
    )
      other.enabled = false
  }
}
export function editableBoost(data: Workspace, profileId: string, host: string, id?: string) {
  const designs = data.boosts.filter((b) => b.profileId === profileId && b.host === host)
  if (id) return designs.find((b) => b.id === id)
  return designs.find((b) => b.enabled) ?? designs[0]
}
