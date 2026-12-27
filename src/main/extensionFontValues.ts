import { familyName, fontSize, pageFonts, webFontPreferences, type PageFonts } from '../shared/pageFonts'

// Chrome's generic names differ both from Preferences and from Electron.
// The native view accepts these families for Blink's common script only.
const families = {
  standard: 'standard',
  serif: 'serif',
  sansserif: 'sansSerif',
  fixed: 'monospace',
  cursive: 'cursive',
  fantasy: 'fantasy',
  math: 'math',
} as const
const sizes = {
  DefaultFontSize: 'size',
  DefaultFixedFontSize: 'fixed',
  MinimumFontSize: 'minimum',
} as const
type Family = keyof typeof families
type Size = keyof typeof sizes
export type FontKey = Family | Size
export type FontOverrides = Partial<Record<Size, number> & Record<Family, string>>
export const fontKeys = [...Object.keys(families), ...Object.keys(sizes)] as FontKey[]
export type FontRequest = 'get' | 'set' | 'clear'
function isFamily(key: FontKey): key is Family {
  return Object.hasOwn(families, key)
}

export function fontOperation(op: FontRequest, name: unknown, input: unknown) {
  if (typeof name !== 'string' || (name !== 'Font' && !Object.hasOwn(sizes, name)))
    throw Error('Unknown font setting.')
  if (input === undefined && name !== 'Font' && op !== 'set') input = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected font settings.')
  const details = input as Record<string, unknown>
  const allowed = name === 'Font' ? ['genericFamily', 'script'] : []
  if (op === 'set') allowed.push(name === 'Font' ? 'fontId' : 'pixelSize')
  if (Object.keys(details).some((k) => !allowed.includes(k))) throw Error('Unsupported font options.')
  let key: FontKey
  if (name === 'Font') {
    if (details.script !== undefined && details.script !== 'Zyyy')
      throw Error('Only common-script fonts (Zyyy) are supported.')
    if (typeof details.genericFamily !== 'string' || !Object.hasOwn(families, details.genericFamily))
      throw Error('Unknown font family.')
    key = details.genericFamily as Family
  } else key = name as Size
  const edit = (values: FontOverrides) => {
    const next = { ...values }
    if (op === 'clear' || (op === 'set' && isFamily(key) && details.fontId === '')) delete next[key]
    else if (op === 'set') {
      if (isFamily(key)) {
        const value = familyName(details.fontId)
        if (!value) throw Error('Invalid font name.')
        next[key] = value
      } else {
        const value = fontSize(sizes[key], details.pixelSize)
        if (value === undefined) throw Error('Unsupported font size.')
        next[key] = value
      }
    }
    return next
  }
  return { key, edit }
}

interface Layer {
  id: string
  values: FontOverrides
}
export function effectiveFonts(base: PageFonts | undefined, layers: readonly Layer[], mac: boolean) {
  const defaults = pageFonts(base, mac)
  const names = webFontPreferences(base, mac).defaultFontFamily
  const owners: Partial<Record<FontKey, string>> = {}
  const values: FontOverrides = {}
  const mergedFamilies = { ...base?.families }
  const settings: PageFonts = {
    ...base,
    // Chrome keeps the two size settings independent when an extension
    // controls just one of them.
    fixed: defaults.fixed,
    families: mergedFamilies,
  }
  for (const key of fontKeys) {
    if (isFamily(key)) values[key] = names?.[families[key]] ?? ''
    else values[key] = defaults[sizes[key]]
  }
  // An extension owns only the fields it set. Clearing a field reveals
  // the previous extension's choice or the user's most recent preference.
  for (const layer of layers) {
    for (const key of fontKeys) {
      if (!Object.hasOwn(layer.values, key)) continue
      if (isFamily(key)) {
        const value = familyName(layer.values[key])
        if (!value) continue
        mergedFamilies[families[key]] = value
        values[key] = value
      } else {
        const value = fontSize(sizes[key], layer.values[key])
        if (value === undefined) continue
        settings[sizes[key]] = value
        values[key] = value
      }
      owners[key] = layer.id
    }
  }
  return { owners, values, settings: Object.keys(owners).length ? settings : base }
}
type State = ReturnType<typeof effectiveFonts>
export function fontDetails(state: State, id: string, key: FontKey) {
  const owner = state.owners[key]
  const levelOfControl = !owner
    ? 'controllable_by_this_extension'
    : owner === id
      ? 'controlled_by_this_extension'
      : 'controlled_by_other_extensions'
  return isFamily(key)
    ? { fontId: state.values[key], levelOfControl }
    : { pixelSize: state.values[key], levelOfControl }
}
export function fontChange(state: State, id: string, key: FontKey) {
  const properties = fontDetails(state, id, key)
  return isFamily(key)
    ? { name: 'onFontChanged', details: { ...properties, genericFamily: key, script: 'Zyyy' } }
    : { name: 'on' + key + 'Changed', details: properties }
}
