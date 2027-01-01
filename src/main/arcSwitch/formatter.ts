import { dict } from '../../shared/arcFormat'
import type { JsonDisplay } from '../../shared/jsonDocument'
import { MB, SourceFolder, SwitchError } from './files'
import { liveValues } from './levelSnapshot'

// Arc's Developer Mode used callumlocke/json-formatter. Resolve just the
// current themeOverride from the extension's local user preferences. The
// extension, other values and the raw record never cross into the new Profile.
export const formatterID = 'bcjindcccaagfpapjjmafapmmgkkhgoa'
const key = Buffer.from('user_prefs_v3')

export function readFormatter(
  files: SourceFolder,
  directory: string,
  enabled: boolean,
): JsonDisplay | undefined {
  if (!enabled) return 'off'
  return files.optional<JsonDisplay | undefined>(directory + ' · JSON Formatter', () => {
    const path = files.path(['User Data', directory, 'Local Extension Settings', formatterID], 'dir')
    if (!path) return
    const folder = new SourceFolder(path)
    if (!folder.path(['CURRENT'])) return
    const [prefs] = liveValues(folder, (k) => (k.equals(key) ? 'theme' : undefined), 1, 4 * MB)
    if (!prefs) return
    if (prefs.value.length > 4096) throw new SwitchError('The display setting is too large.')
    const value = new TextDecoder('utf-8', { fatal: true }).decode(prefs.value)
    switch (dict(JSON.parse(value)).themeOverride) {
      case 'force_light':
        return 'light'
      case 'force_dark':
        return 'dark'
      case 'system':
        return 'device'
      default:
        return undefined
    }
  })
}
