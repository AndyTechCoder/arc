// The menu follows NSSavePanel. Chromium stores its own enumeration, with
// HTML Only at 0 and Single File at 2. Never use a saved number as a menu index.
export const pageFormats = ['HTMLComplete', 'MHTML', 'HTMLOnly'] as const
export type PageFormat = (typeof pageFormats)[number]

export const pageFilters = [
  { name: 'Webpage, Complete', extensions: ['html'] },
  { name: 'Webpage, Single File', extensions: ['mhtml', 'mht'] },
  { name: 'Webpage, HTML Only', extensions: ['htm'] },
]

export function chromiumPageFormat(value: unknown): PageFormat | undefined {
  switch (value) {
    case 0:
      return 'HTMLOnly'
    case 1:
      return 'HTMLComplete'
    case 2:
      return 'MHTML'
    default:
      return
  }
}

export function pageFormatTitle(format: PageFormat) {
  return pageFilters[pageFormats.indexOf(format)]?.name
}
