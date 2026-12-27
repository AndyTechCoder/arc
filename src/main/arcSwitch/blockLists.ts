import type { SwitchPreview } from '../../shared/arcSwitch'
import { dict, unwrap } from '../../shared/arcFormat'
import { availableSources, filterSources } from '../../shared/filterSources'
import { MB, type SourceFolder } from './files'
import { validHost } from './profiles'

// Only identifiers in the bundled 1.178.2 manifest have a counterpart.
// Never import a subscription URL, publisher title, cached rules or ETag.
const localIDs = new Map([
  ['EasyList', 'ads'],
  ['EasyPrivacy', 'trackers'],
  ['CookieMonster', 'fanboy'],
  ['AdGuardCookies', 'adguard'],
])
function identifier(raw: unknown) {
  const value = unwrap(raw)
  const id = typeof value === 'string' ? value : unwrap(dict(value).id)
  if (typeof id !== 'string' || id.length > 64) return
  return availableSources.has(id) ? id : localIDs.get(id)
}

function exceptions(files: SourceFolder, raw: unknown) {
  if (raw == null) return []
  if (!Array.isArray(raw) || raw.length > 10000) {
    files.problem('Ad blocker · Couldn’t read this list of site exceptions.')
    return []
  }
  const hosts = new Set<string>()
  for (const value of raw) {
    const host =
      typeof value === 'string' && value.length <= 253 ? validHost(value.toLowerCase()) : undefined
    if (!host || !/^[a-z0-9.-]+$/.test(host) || host.startsWith('.') || host.includes('..')) {
      files.problem(
        'Ad blocker · Some site exceptions were skipped. Only exact host names can be copied.',
      )
      continue
    }
    hosts.add(host)
  }
  return [...hosts].sort()
}

export function readBlockLists(
  files: SourceFolder,
): Pick<SwitchPreview, 'blockLists' | 'blockExceptions'> {
  // A single saved list can contain megabytes of cached text. Only read
  // this optional file after the sidebar and Profile data have been read.
  const source = files.json(['BlockList.json'], 48 * MB, 'Ad blocker')
  const result: Pick<SwitchPreview, 'blockLists' | 'blockExceptions'> = {}
  const hosts = exceptions(files, unwrap(source.excludedHosts))
  if (hosts.length) result.blockExceptions = hosts
  const raw = unwrap(source.enabledBlockLists)
  if (raw == null) return result
  if (!Array.isArray(raw) || raw.length > 256) {
    files.problem('Ad blocker · Couldn’t identify the enabled filter lists.')
    return result
  }
  const found = new Set<string>()
  let skipped = 0
  for (const entry of raw) {
    const id = identifier(entry)
    if (id) found.add(id)
    else skipped++
  }
  if (skipped) files.problem('Ad blocker · Some lists have no supported equivalent and were left out.')
  // An explicitly empty set is different from a missing list, an old
  // per-Profile dictionary or a set consisting only of unknown names.
  if (found.size || !raw.length) {
    const ids = filterSources.filter((source) => found.has(source.id)).map((source) => source.id)
    result.blockLists = { ids, skipped }
  }
  return result
}
