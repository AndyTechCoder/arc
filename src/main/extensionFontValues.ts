import {
  familyName,
  fontFields,
  fontScript,
  fontSize,
  pageFonts,
  scriptFonts,
  webFontPreferences,
  type PageFonts,
} from '../shared/pageFonts'

const sizes = {
  DefaultFontSize: 'size',
  DefaultFixedFontSize: 'fixed',
  MinimumFontSize: 'minimum',
} as const
type Family = keyof typeof fontFields
type Size = keyof typeof sizes
// Keep the original keys for common-script controls, including old grants.
type Name = Family | `${Family}:${string}`
export type FontKey = Name | Size
export type FontOverrides = Partial<Record<Size, number> & Record<Name, string>>
export type FontRequest = 'get' | 'set' | 'clear'
const families = Object.keys(fontFields) as Family[]
function isSize(key: string): key is Size {
  return Object.hasOwn(sizes, key)
}
function isFamily(key: unknown): key is Family {
  return typeof key === 'string' && Object.hasOwn(fontFields, key)
}
function familyKey(family: Family, script: string): Name {
  return script === 'Zyyy' ? family : `${family}:${script}`
}
function familyInfo(key: string) {
  if (isFamily(key)) return { genericFamily: key, script: 'Zyyy' }
  const [genericFamily, script, extra] = key.split(':')
  if (!isFamily(genericFamily) || !fontScript(script) || extra !== undefined) return
  return { genericFamily, script }
}

export function fontOperation(op: FontRequest, name: unknown, input: unknown) {
  if (typeof name !== 'string' || (name !== 'Font' && !isSize(name)))
    throw Error('Unknown font setting.')
  if (input === undefined && name !== 'Font' && op !== 'set') input = {}
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected font settings.')
  const details = input as Record<string, unknown>
  const allowed = name === 'Font' ? ['genericFamily', 'script'] : []
  if (op === 'set') allowed.push(name === 'Font' ? 'fontId' : 'pixelSize')
  if (Object.keys(details).some((k) => !allowed.includes(k))) throw Error('Unsupported font options.')
  let key: FontKey
  if (name === 'Font') {
    const script = details.script === undefined ? 'Zyyy' : details.script
    if (script !== 'Zyyy' && !fontScript(script)) throw Error('Unknown font script.')
    if (!isFamily(details.genericFamily)) throw Error('Unknown font family.')
    key = familyKey(details.genericFamily, script)
  } else key = name
  const edit = (values: FontOverrides) => {
    const next = { ...values }
    if (op === 'clear' || (op === 'set' && !isSize(key) && details.fontId === '')) delete next[key]
    else if (op === 'set') {
      if (!isSize(key)) {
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
  for (const key of Object.keys(sizes) as Size[]) values[key] = defaults[sizes[key]]
  for (const name of families) values[name] = names?.[fontFields[name]] ?? ''
  const scripts: NonNullable<PageFonts['scripts']> = {}
  for (const { script, families: choices } of scriptFonts(base)) {
    scripts[script] = choices
    for (const name of families) {
      const value = choices[fontFields[name]]
      if (value) values[familyKey(name, script)] = value
    }
  }
  // An extension owns only the fields it set. Clearing a field reveals
  // the previous extension's choice or the user's most recent preference.
  for (const layer of layers) {
    for (const key of Object.keys(layer.values) as FontKey[]) {
      if (isSize(key)) {
        const value = fontSize(sizes[key], layer.values[key])
        if (value === undefined) continue
        settings[sizes[key]] = value
        values[key] = value
      } else {
        const info = familyInfo(key)
        const value = familyName(layer.values[key])
        if (!info || !value) continue
        const { script, genericFamily } = info
        const field = fontFields[genericFamily]
        if (script === 'Zyyy') mergedFamilies[field] = value
        else (scripts[script] ??= {})[field] = value
        values[key] = value
      }
      owners[key] = layer.id
    }
  }
  if (Object.keys(scripts).length) settings.scripts = scripts
  return { owners, values, settings: Object.keys(owners).length ? settings : base }
}
type State = ReturnType<typeof effectiveFonts>

export function changedFonts(before: State, after: State) {
  const keys = new Set([...Object.keys(before.values), ...Object.keys(after.values)] as FontKey[])
  return [...keys].filter(
    (key) => before.values[key] !== after.values[key] || before.owners[key] !== after.owners[key],
  )
}
export function fontDetails(state: State, id: string, key: FontKey) {
  const owner = state.owners[key]
  const levelOfControl = !owner
    ? 'controllable_by_this_extension'
    : owner === id
      ? 'controlled_by_this_extension'
      : 'controlled_by_other_extensions'
  return isSize(key)
    ? { pixelSize: state.values[key], levelOfControl }
    : { fontId: state.values[key] ?? '', levelOfControl }
}
export function fontChange(state: State, id: string, key: FontKey) {
  const properties = fontDetails(state, id, key)
  return isSize(key)
    ? { name: 'on' + key + 'Changed', details: properties }
    : { name: 'onFontChanged', details: { ...properties, ...familyInfo(key)! } }
}
