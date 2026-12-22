import type { SwitchSidebarVersion } from '../../shared/arcSwitch'
import { SourceFolder } from './files'

export const currentSidebar = 'StorableSidebar.json'
export const exportedLinks = 'Arc Data Export.md'
export const versionLimit = 24

// Arc uses yyyy-MM-dd-HH-mm-ss-SSS for dated Storable files. Include
// the common separator variants without accepting arbitrary JSON files.
// The date keys are sortable and independent of Finder's copy timestamp.
function dateOf(name: string) {
  const m = /^StorableSidebar[._ -](\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)(?:-(\d{3}))?\.json$/.exec(
    name,
  )
  if (!m) return
  const [, y, mo, d, h, mi, s, ms] = m
  const date = y + '-' + mo + '-' + d + 'T' + h + ':' + mi + ':' + s + '.' + (ms || '000')
  const timestamp = Date.parse(date + 'Z')
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== date + 'Z') return
  return date.replace('T', ' ')
}

export function sidebarVersions(files: SourceFolder) {
  const names = files.optional('Saved sidebars', () => files.filenames([])) ?? []
  const result: SwitchSidebarVersion[] = []
  if (names.includes(currentSidebar)) result.push({ kind: 'current', name: currentSidebar })
  const dated: SwitchSidebarVersion[] = []
  for (const name of names) {
    const date = dateOf(name)
    if (date) dated.push({ kind: 'dated', date, name })
  }
  dated.sort((a, b) => b.date!.localeCompare(a.date!))
  if (dated.length > versionLimit)
    files.problem(
      'Showing the ' +
        versionLimit +
        ' newest dated sidebars. Choose a separate sidebar backup to use an older copy.',
    )
  result.push(...dated.slice(0, versionLimit))
  if (names.includes(exportedLinks)) result.push({ kind: 'markdown', name: exportedLinks })
  return result
}
