import { constants, type BigIntStats } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { documentFormats } from '../shared/localFile'
import { maxArchive, maxResources, type ArchivePart } from './archiveMime'
import type { ChosenFile } from './fileReader'

// Record just the members that Chromium saved. A similarly named folder
// next to an arbitrary document never grants access to the folder.
export interface SavedResources {
  document: string
  version: string
  folder: string
  folderIdentity: string
  entries: { name: string; version: string }[]
}

export function archiveIdentity(s: BigIntStats) {
  return [s.dev, s.ino, s.birthtimeNs].join(':')
}
export function archiveVersion(s: BigIntStats) {
  // Publishing a staged file can change its link count and ctime.
  return [archiveIdentity(s), s.mtimeNs, s.size].join(':')
}

function nameOnly(name: string) {
  return typeof name === 'string' && !!name && !name.startsWith('.') && !/[/\\\u0000-\u001f]/.test(name)
}

function contentType(name: string, bytes: Buffer) {
  const ext = extname(name).slice(1).toLowerCase()
  if (ext === 'css') return 'text/css'
  if (['woff', 'woff2', 'otf', 'ttf'].includes(ext)) return 'font/' + ext
  const type = documentFormats.get(ext)
  if (type?.match(/^(image|audio|video)\//)) return type
  // Chromium uses the original URL's last component even when there's
  // no file extension. Only recognize image formats in that case.
  const signature = bytes.subarray(0, 512).toString('latin1')
  if (signature.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (/^GIF8[79]a/.test(signature)) return 'image/gif'
  if (signature.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP') return 'image/webp'
  if (/^(?:\xef\xbb\xbf)?\s*(?:<\?xml[^>]*>\s*)?<svg[\s>]/i.test(signature)) return 'image/svg+xml'
  return
}

async function member(path: string, version: string, limit: number) {
  const valid = (s: BigIntStats) =>
    s.isFile() && s.nlink === 1n && s.size > 0n && s.size <= limit && archiveVersion(s) === version
  if (!valid(await lstat(path, { bigint: true }))) return
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat({ bigint: true })
    if (!valid(stat)) return
    const bytes = Buffer.alloc(Number(stat.size))
    for (let offset = 0; offset < bytes.length;) {
      const result = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!result.bytesRead) return
      offset += result.bytesRead
    }
    if (valid(await file.stat({ bigint: true }))) return bytes
    return
  } finally {
    await file.close()
  }
}

export async function loadResources(
  url: string,
  file: ChosenFile,
  record: SavedResources | undefined,
  data: Uint8Array,
  signal: AbortSignal,
) {
  const parts: ArchivePart[] = [{ type: 'text/html', url, data }]
  if (
    !record ||
    record.document !== file.identity ||
    !nameOnly(record.folder) ||
    !record.folder.endsWith('_files') ||
    !Array.isArray(record.entries) ||
    record.entries.length >= maxResources
  )
    return parts
  const document = await lstat(file.path, { bigint: true }).catch(() => undefined)
  if (!document?.isFile() || document.nlink !== 1n || archiveVersion(document) !== record.version)
    return parts
  const folder = join(dirname(file.path), record.folder)
  const directory = await lstat(folder, { bigint: true }).catch(() => undefined)
  if (!directory?.isDirectory() || archiveIdentity(directory) !== record.folderIdentity) return parts
  let remaining = maxArchive - data.byteLength
  for (const entry of record.entries) {
    if (signal.aborted || remaining <= 0) break
    if (!entry || !nameOnly(entry.name)) continue
    const bytes = await member(join(folder, entry.name), entry.version, remaining).catch(() => undefined)
    if (!bytes) continue
    remaining -= bytes.byteLength
    const type = contentType(entry.name, bytes)
    if (!type) continue
    const relative = './' + encodeURIComponent(record.folder) + '/' + encodeURIComponent(entry.name)
    parts.push({ type, url: new URL(relative, url).href, data: Uint8Array.from(bytes) })
  }
  return parts
}
