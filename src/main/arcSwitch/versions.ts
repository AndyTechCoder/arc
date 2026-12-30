import type { SwitchSidebarVersion, DatedSwitchFile } from '../../shared/arcSwitch'
import type { SourceFolder } from './files'

export const currentSidebar = 'StorableSidebar.json'
export const exportedLinks = 'Arc Data Export.md'
const versionLimit = 24

// Arc uses yyyy-MM-dd-HH-mm-ss-SSS for dated Storable files. Include
// the common separator variants without accepting arbitrary JSON files.
// The date keys are sortable and independent of Finder's copy timestamp.
function snapshot(name: string) {
  const m =
    /^Storable(Sidebar|Windows|ArchiveItems|Archive)[._ -](\d{4})-(\d\d)-(\d\d)-(\d\d)-(\d\d)-(\d\d)(?:-(\d{3}))?\.json$/.exec(
      name,
    )
  if (!m) return
  const [, kind, y, mo, d, h, mi, s, ms] = m
  const date = y + '-' + mo + '-' + d + 'T' + h + ':' + mi + ':' + s + '.' + (ms || '000')
  const timestamp = Date.parse(date + 'Z')
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== date + 'Z') return
  return { kind, date: date.replace('T', ' ') }
}

export function savedVersions(files: SourceFolder, separateSidebar: boolean) {
  const names = files.optional('Saved versions', () => files.filenames([])) ?? []
  const sidebars: SwitchSidebarVersion[] = []
  const archives: DatedSwitchFile[] = []
  const windows: DatedSwitchFile[] = []
  const dated: DatedSwitchFile[] = []
  for (const name of names) {
    const saved = snapshot(name)
    if (!saved) continue
    const list = saved.kind === 'Sidebar' ? dated : saved.kind === 'Windows' ? windows : archives
    list.push({ name, date: saved.date })
  }
  const newest = (a: DatedSwitchFile, b: DatedSwitchFile) => b.date.localeCompare(a.date)
  if (!separateSidebar) {
    if (names.includes(currentSidebar)) sidebars.push({ kind: 'current', name: currentSidebar })
    if (dated.length > versionLimit)
      files.problem(
        'Showing the ' +
          versionLimit +
          ' newest dated sidebars. Choose a separate sidebar backup to use an older copy.',
      )
    for (const entry of dated.sort(newest).slice(0, versionLimit))
      sidebars.push({ kind: 'dated', ...entry })
    if (names.includes(exportedLinks)) sidebars.push({ kind: 'markdown', name: exportedLinks })
  }
  if (archives.length > versionLimit)
    files.problem('Showing the ' + versionLimit + ' newest dated Archive files.')
  if (windows.length > versionLimit)
    files.problem('Showing the ' + versionLimit + ' newest dated window layouts.')
  return {
    sidebars,
    archives: archives.sort(newest).slice(0, versionLimit),
    windows: windows.sort(newest).slice(0, versionLimit),
  }
}
