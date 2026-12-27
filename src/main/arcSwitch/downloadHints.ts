import { dict } from '../../shared/arcFormat'
import { downloadKey, sameDownloadType } from './downloadNames'
import { arcMillis } from './layout'

interface Rename {
  name: string
  time: number
}

// Arc keeps rename dates separately from the per-Profile Chromium history.
// Only a GUID can identify a download across those stores. In particular,
// never use numeric rowids, positions, an address or a matching timestamp.
export type DownloadHints = ReadonlyMap<string, Rename>
function downloadGuid(raw: unknown) {
  if (
    typeof raw === 'string' &&
    /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(raw) &&
    !/^[0-]+$/.test(raw)
  )
    return raw.toLowerCase()
  return undefined
}

// Read only the final path component. The folder name is never stored, used
// as a search root, opened or even checked for existence.
function savedName(raw: unknown) {
  if (
    typeof raw !== 'string' ||
    raw.length > 4096 ||
    !/^file:\/\/\/[^/]/i.test(raw) ||
    /[?#\\\p{Cc}]|%(?:2f|5c|00)/iu.test(raw)
  )
    return
  try {
    const parts = decodeURIComponent(raw.slice(8)).split('/')
    if (parts.length < 2 || parts.some((p) => !p || p === '.' || p === '..')) return
    return downloadKey(parts.at(-1)!)
  } catch {
    return
  }
}

export function readDownloadHints(source: unknown, now = Date.now()): DownloadHints {
  const hints = new Map<string, Rename>()
  const seen = new Set<string>()
  const rows = dict(dict(source).downloadIDToFilenameMap)
  for (const key of Object.keys(rows)) {
    const id = downloadGuid(key)
    if (!id) continue
    if (seen.has(id)) {
      hints.delete(id)
      continue
    }
    seen.add(id)
    const row = dict(rows[key])
    const time = arcMillis(row.date, now)
    const name = savedName(row.url)
    if (time && name) hints.set(id, { name, time })
  }
  return hints
}

export function downloadHint(
  hints: DownloadHints | undefined,
  guid: unknown,
  name: string,
  started: number,
) {
  if (!hints?.size) return
  const key = downloadGuid(guid)
  const hint = key && hints.get(key)
  const original = downloadKey(name)
  if (
    hint &&
    original &&
    hint.time >= started &&
    original !== hint.name &&
    sameDownloadType(original, hint.name)
  )
    return hint.name
  return undefined
}
