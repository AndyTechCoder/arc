// Values used by Chromium's Appearance menu and its more precise Fonts
// subpage. These are CSS pixels. Page zoom and minimum type are separate.
export const fontPresets = [
  [9, 'Very small'],
  [12, 'Small'],
  [16, 'Medium (Recommended)'],
  [20, 'Large'],
  [24, 'Very large'],
] as const
export const fontSizes = [
  9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 40, 44, 48, 56, 64, 72,
]
export const minimumSizes = [0, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24]
export const fontSlots = [
  ['standard', 'Standard font'],
  ['serif', 'Serif font'],
  ['sansSerif', 'Sans-serif font'],
  ['monospace', 'Fixed-width font'],
  ['math', 'Mathematical font'],
] as const
export type FontSlot = (typeof fontSlots)[number][0]
export interface PageFonts {
  size?: number
  fixed?: number
  minimum?: number
  // Chromium has two additional common-script families outside its
  // five Appearance controls. Preserve them on unrelated edits.
  families?: Partial<Record<FontSlot | 'cursive' | 'fantasy', string>>
}

export function familyName(name: unknown) {
  if (
    typeof name !== 'string' ||
    name.length > 128 ||
    /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069"\\]/u.test(name)
  )
    return
  const label = name.trim()
  if (!label || label.startsWith('.') || label === 'LastResort') return
  return label
}

const sizes = { size: [9, 72], fixed: [6, 72], minimum: [0, 24] } as const
export function fontSize(key: keyof typeof sizes, value: unknown) {
  const [min, max] = sizes[key]
  if (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max) return value
  return undefined
}

export function chooseSize(size: number) {
  const standard = fontSize('size', size) ?? 16
  return { size: standard, fixed: standard - 3 }
}

export function pageFonts(preferences: PageFonts | undefined, mac: boolean) {
  const families: Record<FontSlot, string> = mac
    ? {
        standard: 'Times',
        serif: 'Times',
        sansSerif: 'Helvetica',
        monospace: 'Menlo',
        math: 'STIX Two Math',
      }
    : {
        standard: 'Times New Roman',
        serif: 'Times New Roman',
        sansSerif: 'Arial',
        monospace: 'Courier New',
        math: 'Latin Modern Math',
      }
  for (const [slot] of fontSlots) {
    const name = familyName(preferences?.families?.[slot])
    if (name) families[slot] = name
  }
  const size = fontSize('size', preferences?.size) ?? 16
  return {
    size,
    fixed: fontSize('fixed', preferences?.fixed) ?? size - 3,
    minimum: fontSize('minimum', preferences?.minimum) ?? 0,
    families,
  }
}

export function webFontPreferences(preferences: PageFonts | undefined, mac: boolean) {
  if (!mac && !preferences) return {}
  const { size, fixed, minimum, families } = pageFonts(preferences, mac)
  const defaults = mac ? { cursive: 'Apple Chancery', fantasy: 'Papyrus' } : undefined
  const defaultFontFamily = { ...families, ...defaults }
  for (const slot of ['cursive', 'fantasy'] as const) {
    const name = familyName(preferences?.families?.[slot])
    if (name) defaultFontFamily[slot] = name
  }
  return {
    defaultFontSize: size,
    defaultMonospaceFontSize: fixed,
    minimumFontSize: minimum,
    defaultFontFamily,
  }
}
