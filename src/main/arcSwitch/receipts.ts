import { validHiddenPaths } from '../hiddenMedia'
import { readLittleSize, saveLittleSize } from '../littleSize'
import { sourceNames, type MediaSource } from '../../shared/libraryMedia'
import { isLibraryPage } from '../../shared/libraryPages'
import type { LibraryDB } from '../storage'
import type { SwitchReport } from '../../shared/arcSwitch'
import { countSwitch } from '../../shared/arcSwitch'
import type { Workspace } from '../../shared/types'

const key = 'arc-switch-report'
const mediaKey = 'arc-switch-media-exclusions'

function pendingSources(library: LibraryDB) {
  const pending = library.get<{ sources?: MediaSource[]; paths?: string[] } | MediaSource[] | null>(
    mediaKey,
    null,
  )
  const sources = Array.isArray(pending) ? pending : pending?.sources
  return {
    sources: Array.isArray(sources) ? sourceNames.filter((s) => sources.includes(s)) : [],
    paths: Array.isArray(pending) ? [] : validHiddenPaths(pending?.paths),
  }
}

// Media.json is local to this Mac and lives outside the Library database.
// Leave the exclusions pending until its atomic write succeeds. Replaying
// this after an interruption can only remove sources.
export function applyMediaExclusions(
  library: LibraryDB,
  exclude: (sources: MediaSource[], paths: string[]) => void,
) {
  const { sources, paths } = pendingSources(library)
  if (!sources.length && !paths.length) return
  exclude(sources, paths)
  library.put(mediaKey, null)
}
function all(library: LibraryDB): SwitchReport[] {
  const entries = library.get<SwitchReport[] | SwitchReport | null>(key, null)
  return !entries ? [] : Array.isArray(entries) ? entries : [entries]
}

function retaining(report: SwitchReport, keep: (id: string) => boolean): SwitchReport[] {
  const profiles = report.profiles.filter((p) => keep(p.id))
  if (!profiles.length) return []
  if (profiles.length === report.profiles.length) return [report]
  // Discard the original free-text notices, which can include a removed
  // Profile's local display name. No deleted Profile metadata is retained.
  const counts = countSwitch(profiles.map((p) => p.counts))
  return [
    {
      ...report,
      profiles,
      spaceId: profiles[0].spaceId,
      skipped: [],
      archiveDate: counts.archive ? report.archiveDate : undefined,
      counts,
    },
  ]
}

export function forgetSwitch(library: LibraryDB, id: string) {
  const previous = all(library)
  if (previous.some((r) => r.profiles.some((p) => p.id === id)))
    library.put(
      key,
      previous.flatMap((r) => retaining(r, (k) => k !== id)),
    )
}

export function receipts(library: LibraryDB, workspace: Workspace) {
  const owners = new Set(workspace.profiles.map((p) => p.id))
  return all(library).flatMap((r) => retaining(r, (k) => owners.has(k)))
}

export function readReport(library: LibraryDB, workspace: Workspace, ticket?: string) {
  return receipts(library, workspace).find((r) => !ticket || r.id === ticket)
}

export function rememberSwitch(library: LibraryDB, report: SwitchReport, hiddenPaths?: string[]) {
  // Only after the sidebar has been published. The pending marker
  // survives interruption and replaying each of these writes is safe.
  if (typeof report.askLittleProfile === 'boolean') library.askLittleProfile = report.askLittleProfile
  const device = report.device
  if (isLibraryPage(device?.libraryPage)) library.put('library-page', device.libraryPage)
  if (device?.archiveNoticeSeen === true) library.put('auto-archive-education', true)
  const size = readLittleSize(device?.littleWindowSize)
  if (size) saveLittleSize(library, size)
  const exclusions = device?.disabledMediaSources
  const paths = validHiddenPaths(hiddenPaths)
  if ((Array.isArray(exclusions) && exclusions.length) || paths.length) {
    const pending = pendingSources(library)
    library.put(mediaKey, {
      sources: sourceNames.filter(
        (s) => pending.sources.includes(s) || (Array.isArray(exclusions) && exclusions.includes(s)),
      ),
      paths: [...new Set([...pending.paths, ...paths])],
    })
  }
  library.put(key, [report, ...all(library).filter((r) => r.id !== report.id)])
}
