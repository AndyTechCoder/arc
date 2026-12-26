import type { SwitchDeviceChoices } from '../../shared/arcSwitch'
import { dict, string, unwrap } from '../../shared/arcFormat'
import { libraryPages, type LibraryPage } from '../../shared/libraryPages'
import { MB, type SourceFolder } from './files'

const homePages = new Map<string, LibraryPage>([
  ['screenshotsAndCaptures', 'media'],
  ['downloads', 'downloads'],
  ['easelsAndNotes', 'documents'],
  ['spaces', 'spaces'],
  ['boosts', 'boosts'],
  ['archive', 'archive'],
])

function readPage(raw: unknown) {
  const page = unwrap(raw)
  if (typeof page === 'string') return homePages.get(page)
  const fields = Object.entries(dict(page))
  if (fields.length !== 1) return
  const [name, content] = fields[0]
  if (name === 'rawValue') return homePages.get(string(content))
  if (content && typeof content === 'object' && !Array.isArray(content) && !Object.keys(content).length)
    return homePages.get(name)
  return undefined
}

export function readDeviceChoices(files: SourceFolder, archiveNoticeSeen: boolean) {
  const choices: SwitchDeviceChoices = {}
  const labels: string[] = []
  // Inspect only the selected Library page. In particular, never infer
  // consent from folder permissions or Media onboarding on another app.
  const selected = new Set<LibraryPage>()
  for (const name of ['StorableHome.json', 'StorableLibrary.json']) {
    const file = files.json([name], 8 * MB)
    for (const row of [file, dict(unwrap(file.preferences)), dict(unwrap(file.currentPreferences))]) {
      const page = readPage(row.lastSelectedHomePage)
      if (page) selected.add(page)
    }
  }
  if (selected.size > 1)
    files.problem('Two different Library pages were saved. Your Library selection will stay unchanged.')
  if (selected.size === 1) {
    const entry = libraryPages.find(([id]) => selected.has(id))!
    choices.libraryPage = entry[0]
    labels.push('Last Library page · ' + entry[1])
  }
  if (archiveNoticeSeen) {
    choices.archiveNoticeSeen = true
    labels.push('Auto-Archive introduction · Already shown')
  }
  return { choices, labels }
}
