import type { SwitchDeviceChoices } from '../../shared/arcSwitch'
import { dict, pairs, string, unwrap } from '../../shared/arcFormat'
import { libraryPages, type LibraryPage } from '../../shared/libraryPages'
import { mediaSources, sourceNames, type MediaSource } from '../../shared/libraryMedia'
import { importedPathKey } from '../hiddenMedia'
import { MB, type SourceFolder } from './files'

const homePages = new Map<string, LibraryPage>([
  ['screenshotsAndCaptures', 'media'],
  ['downloads', 'downloads'],
  ['easelsAndNotes', 'documents'],
  ['spaces', 'spaces'],
  ['boosts', 'boosts'],
  ['archive', 'archive'],
])

const homeSources = new Map<string, MediaSource>([
  ['documents', 'documents'],
  ['desktop', 'desktop'],
  ['screenshot', 'screenshots'],
  ['capture', 'captures'],
  ['download', 'downloads'],
])

function readChoice<T>(choices: Map<string, T>, raw: unknown) {
  const value = unwrap(raw)
  if (typeof value === 'string') return choices.get(value)
  const fields = Object.entries(dict(value))
  if (fields.length !== 1) return
  const [name, content] = fields[0]
  if (name === 'rawValue') return choices.get(string(content))
  if (content && typeof content === 'object' && !Array.isArray(content) && !Object.keys(content).length)
    return choices.get(name)
  return undefined
}

export function readDeviceChoices(
  files: SourceFolder,
  {
    archiveNoticeSeen,
    littleWindowSize,
  }: {
    archiveNoticeSeen: boolean
    littleWindowSize?: SwitchDeviceChoices['littleWindowSize']
  },
) {
  const choices: SwitchDeviceChoices = {}
  const labels: string[] = []
  // A checked source in another app never grants access here. Keep only
  // exclusions and ignore folder permissions and Media onboarding entirely.
  const disabled = new Set<MediaSource>()
  const enabled = new Set<MediaSource>()
  const selected = new Set<LibraryPage>()
  for (const name of ['StorableHome.json', 'StorableLibrary.json']) {
    const file = files.json([name], 8 * MB)
    for (const row of [file, dict(unwrap(file.preferences)), dict(unwrap(file.currentPreferences))]) {
      const page = readChoice(homePages, row.lastSelectedHomePage)
      if (page) selected.add(page)
      for (const settings of [row, dict(unwrap(row.badgingPreferences))]) {
        const entries = unwrap(settings.dataSourcePreferences)
        if (Array.isArray(entries) && entries.length % 2 !== 0) continue
        for (const [key, flag] of pairs(entries)) {
          const source = readChoice(homeSources, key)
          if (source && typeof flag === 'boolean') (flag ? enabled : disabled).add(source)
        }
      }
    }
  }
  if (selected.size > 1)
    files.problem('Two different Library pages were saved. Your Library selection will stay unchanged.')
  if (selected.size === 1) {
    const entry = libraryPages.find(([id]) => selected.has(id))!
    choices.libraryPage = entry[0]
    labels.push('Last Library page · ' + entry[1])
  }
  if (sourceNames.some((s) => disabled.has(s) && enabled.has(s)))
    files.problem('Conflicting Library source settings were skipped.')
  const exclusions = sourceNames.filter((s) => disabled.has(s) && !enabled.has(s))
  if (exclusions.length) {
    choices.disabledMediaSources = exclusions
    labels.push('Hide in Library · ' + exclusions.map((s) => mediaSources[s]).join(', '))
  }
  if (littleWindowSize) {
    choices.littleWindowSize = littleWindowSize
    labels.push(`Little Arc window · ${littleWindowSize.width} × ${littleWindowSize.height} pt`)
  }
  if (archiveNoticeSeen) {
    choices.archiveNoticeSeen = true
    labels.push('Auto-Archive introduction · Already shown')
  }
  const paths = new Set<string>()
  const ignored = files.json(['IgnoredPaths.json'], 8 * MB)
  let skipped = false
  for (const name of ['ignoredFilePaths', 'ignoredDirectoryPaths'] as const) {
    const list = ignored[name]
    if (list === undefined) continue
    if (!Array.isArray(list)) {
      skipped = true
      continue
    }
    for (const entry of list) {
      if (paths.size >= 50000) {
        skipped = true
        break
      }
      const key = importedPathKey(entry, name === 'ignoredDirectoryPaths')
      if (key) paths.add(key)
      else skipped = true
    }
  }
  if (skipped)
    files.problem(
      'Some hidden Library paths could not be matched. Check your sources before showing Media.',
    )
  if (paths.size) {
    choices.hiddenMediaPaths = paths.size
    labels.push('Hidden files and folders · ' + paths.size)
  }
  return { choices, labels, hiddenPaths: [...paths] }
}
