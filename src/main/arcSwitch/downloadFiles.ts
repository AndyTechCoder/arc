import { createHash } from 'node:crypto'
import { constants, type BigIntStats } from 'node:fs'
import { open } from 'node:fs/promises'
import { basename } from 'node:path'
import type { Download } from '../../shared/types'
import { archiveVersion } from '../archiveResources'
import { downloadRoot, sameDirectory } from '../downloadDirectory'
import { downloadCandidates, type DownloadCandidate, type DownloadScan } from './downloadTree'
import { fileStamp } from '../downloadRename'
import { downloadKey, sameDownloadType } from './downloadNames'

export interface DownloadMatch {
  record: Download
  path: string
  proof: 'content' | 'details' | 'choice'
  version: string
  changed: bigint
  parent?: DownloadCandidate['parent']
}

export function linkable(record: Download) {
  return !!(
    record.imported &&
    record.state === 'completed' &&
    !record.path &&
    downloadKey(record.name) &&
    record.bytes > 0 &&
    Number.isSafeInteger(record.bytes)
  )
}

function unchanged(stat: BigIntStats | undefined, match: DownloadMatch) {
  return !!(
    stat &&
    stat.isFile() &&
    stat.nlink === 1n &&
    !(stat.mode & 0o111n) &&
    archiveVersion(stat) === match.version &&
    stat.ctimeNs === match.changed
  )
}

export async function matchesFile(match: DownloadMatch) {
  return (
    (!match.parent || (await sameDirectory(match.parent))) &&
    unchanged(await fileStamp(match.path), match)
  )
}

// Hash only files with a corresponding saved checksum, matching base
// name and byte count. Stream from a checked handle and re-check the
// handle and directory entry before using the result.
async function checksum(match: DownloadMatch, valid: () => boolean, report?: (percent: number) => void) {
  const handle = await open(match.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (match.parent && !(await sameDirectory(match.parent))) return
    if (!unchanged(await handle.stat({ bigint: true }), match)) return
    const hash = createHash('sha256')
    const chunk = Buffer.allocUnsafe(Math.min(256 * 1024, match.record.bytes))
    let remaining = match.record.bytes
    while (remaining > 0 && valid()) {
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, remaining), null)
      if (!bytesRead) return
      hash.update(chunk.subarray(0, bytesRead))
      remaining -= bytesRead
      if (remaining) report?.(Math.floor(100 * (1 - remaining / match.record.bytes)))
    }
    if (
      remaining ||
      !unchanged(await handle.stat({ bigint: true }), match) ||
      !(await matchesFile(match))
    )
      return
    return hash.digest('hex')
  } finally {
    await handle.close()
  }
}

async function matchFile(
  path: string,
  rows: Download[],
  single: boolean,
  valid: () => boolean,
  report?: (percent: number) => void,
  parent?: DownloadCandidate['parent'],
) {
  if (parent && !(await sameDirectory(parent))) return
  const stat = await fileStamp(path)
  if (!stat || stat.mode & 0o111n || !valid()) return
  const candidates = rows.filter((r) => BigInt(r.bytes) === stat.size)
  if (!candidates.length) return
  const match: DownloadMatch = {
    record: candidates[0],
    path,
    parent,
    proof: 'choice',
    version: archiveVersion(stat),
    changed: stat.ctimeNs,
  }
  if (candidates.some((r) => r.arcDownload?.sha256)) {
    const value = await checksum(match, valid, report)
    if (!value) return
    const exact = candidates.filter((r) => r.arcDownload?.sha256 === value)
    // Never fall back to a timestamp when the recorded digest disagrees.
    if (exact.length !== 1) return
    return { ...match, record: exact[0], proof: 'content' as const }
  }
  if (single) return match
  // Filesystems with two-second time granularity can round down. A
  // source's Last-Modified date is often unrelated, so require a close
  // completion time and explicit consent even when all three agree.
  const possible = candidates.filter(
    (r) => r.arcDownload?.completed && Math.abs(r.arcDownload.completed - Number(stat.mtimeMs)) <= 2000,
  )
  return possible.length === 1 ? { ...match, record: possible[0], proof: 'details' as const } : undefined
}

export async function selectedDownload(path: string, record: Download, valid: () => boolean) {
  if (!linkable(record) || !valid()) return
  const name = downloadKey(basename(path))
  if (!name) return
  if (
    name !== downloadKey(record.name) &&
    !(record.arcDownload?.sha256 && sameDownloadType(record.name, name))
  )
    return
  return matchFile(path, [record], true, valid)
}

export async function folderDownloads(
  folder: string,
  records: AsyncIterable<Download> | Download[],
  valid: () => boolean,
  options: DownloadScan = {},
) {
  if (!valid()) return
  const selected = await downloadRoot(folder)
  const byName = new Map<string, Download[]>()
  let count = 0
  for await (const row of records) {
    if (!valid()) return
    if (!linkable(row)) continue
    count++
    if (!row.arcDownload?.sha256 && !row.arcDownload?.completed) continue
    const id = downloadKey(row.name)!
    const other =
      row.arcDownload.sha256 && row.arcDownload.renameHint && downloadKey(row.arcDownload.renameHint)
    const keys = other && other !== id && sameDownloadType(id, other) ? [id, other] : [id]
    for (const key of keys) {
      const group = byName.get(key)
      if (group) group.push(row)
      else byName.set(key, [row])
    }
  }
  const scan = await downloadCandidates(selected, byName, valid, options)
  if (!scan || !valid()) return
  const { root, current, paths, subfolders } = scan
  // Both the original and the renamed file may exist. Offer neither if
  // both match. Locate Download can resolve that ambiguity individually.
  const matches = new Map<string, DownloadMatch | undefined>()
  // Bound open handles and digest buffers. Report progress for the first
  // unfinished file in each batch, even when smaller files finish early.
  const width = 4
  for (let start = 0; start < paths.length; start += width) {
    if (!valid()) return
    const batch = paths.slice(start, start + width)
    let first = 0
    const progress: (number | undefined)[] = []
    const results = await Promise.all(
      batch.map(async ({ key, path, parent }, index) => {
        const report = (percent?: number) => {
          progress[index] = percent
          if (index !== first || !valid()) return
          while (progress[first] === 100) ++first
          if (first < batch.length) options.onFile?.(start + first + 1, paths.length, progress[first])
        }
        report()
        const match = await matchFile(path, byName.get(key)!, false, valid, report, parent).catch(
          () => undefined,
        )
        report(100)
        return match
      }),
    )
    for (const match of results) {
      if (!match) continue
      const id = match.record.id
      matches.set(id, matches.has(id) ? undefined : match)
    }
  }
  if (!valid() || !(await current())) return
  return {
    count,
    matches: [...matches.values()].filter((m) => m !== undefined),
    root,
    current,
    subfolders,
  }
}

export function reconnect(match: DownloadMatch): Download {
  const { imported, ...record } = match.record
  const chosen = downloadKey(basename(match.path))
  const renamed = chosen && chosen !== downloadKey(record.name)
  if (!chosen || (renamed && (match.proof !== 'content' || !sameDownloadType(record.name, chosen))))
    throw Error('The selected download does not match.')
  return {
    ...record,
    name: renamed ? chosen : record.name,
    path: match.path,
    fileVersion: match.version,
    arcDownload: { ...record.arcDownload, ...(renamed && { originalName: record.name }), linked: true },
  }
}

export function disconnect(row: Download): Download {
  const { fileVersion, arcDownload, ...record } = row
  const { linked, originalName, ...details } = arcDownload ?? {}
  return {
    ...record,
    name: originalName ?? record.name,
    imported: true,
    path: '',
    ...(Object.keys(details).length && { arcDownload: details }),
  }
}
