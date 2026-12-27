// The index is also the persistent Settings value and the artwork number
// in scripts/icons.mjs. Arc stores a namespaced name in its Mac defaults.
export const appIcons = [
  { key: 'arc.original', title: 'The Original Arc' },
  { key: 'arc.candy', title: 'Candy Arc' },
  { key: 'arc.hologram', title: 'Hologram' },
  { key: 'arc.neon', title: 'Neon' },
  { key: 'arc.flutedGlass', title: 'Fluted Glass' },
  { key: 'arc.schoolbook', title: 'Schoolbook' },
  { key: 'arc.colorful', title: 'Colorful' },
  { key: 'arc.canary', title: 'Canary' },
  { key: 'arc.earlyBirds', title: 'Early Birds' },
] as const

// Never interpolate a path from imported settings or from a window message.
export function appIconFile(index: number, dim = false) {
  if (Number.isInteger(index) && index > 0 && index < appIcons.length) return 'icon-' + index + '.png'
  return dim ? 'icon-sheet.png' : 'icon.png'
}

export function appIconIndex(value: unknown) {
  const index = appIcons.findIndex(({ key }) => key === value)
  return index === -1 ? undefined : index
}
