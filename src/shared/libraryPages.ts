export const libraryPages = [
  ['media', 'Media'],
  ['downloads', 'Downloads'],
  ['documents', 'Easels'],
  ['spaces', 'Spaces'],
  ['boosts', 'Boosts'],
  ['archive', 'Archived Tabs'],
] as const

export type LibraryPage = (typeof libraryPages)[number][0]

export function isLibraryPage(value: unknown): value is LibraryPage {
  return libraryPages.some(([id]) => id === value)
}
