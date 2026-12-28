import { constants } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  rmdir,
  unlink,
} from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, parse } from 'node:path'
import { archiveIdentity, archiveVersion, type SavedResources } from './archiveResources'
import { maxResources } from './archiveMime'

export const pageFormats = ['HTMLComplete', 'MHTML', 'HTMLOnly'] as const
export type PageFormat = (typeof pageFormats)[number]

export const pageFilters = [
  { name: 'Webpage, Complete', extensions: ['html'] },
  { name: 'Webpage, Single File', extensions: ['mhtml', 'mht'] },
  { name: 'Webpage, HTML Only', extensions: ['htm'] },
]

// NSSavePanel returns the explicit format. Electron's cross-platform
// dialog returns only the chosen filename, so keep its filters distinct.
export function pageFormat(path: string, selected?: PageFormat): PageFormat | undefined {
  const ext = extname(path).toLowerCase()
  if (ext === '.mhtml' || ext === '.mht') return !selected || selected === 'MHTML' ? 'MHTML' : undefined
  if (ext !== '.htm' && ext !== '.html') return
  if (selected === 'HTMLComplete' || selected === 'HTMLOnly') return selected
  if (!selected) return ext === '.htm' ? 'HTMLOnly' : 'HTMLComplete'
  return
}

function fit(value: string) {
  let name = ''
  for (const glyph of value) {
    if (Buffer.byteLength(name + glyph) > 204) break
    name += glyph
  }
  return name.trim()
}

function safeStem(value: string, extension: RegExp) {
  return fit(
    value
      .slice(0, 512)
      .replace(/[\\/:*?"<>|\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '-')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .replace(extension, ''),
  )
}

export function pageName(title: string, fallback: string) {
  const ext = /\.(?:html?|mht(?:ml)?)$/i
  return (safeStem(title, ext) || safeStem(fallback, ext) || 'Untitled') + '.html'
}

export function pdfName(suggestion: string) {
  return (safeStem(suggestion, /\.pdf$/i) || 'Document') + '.pdf'
}

async function stamp(path: string) {
  try {
    const stat = await lstat(path, { bigint: true })
    return {
      file: stat.isFile(),
      dir: stat.isDirectory(),
      bytes: Number(stat.size),
      identity: archiveIdentity(stat),
      tag: archiveVersion(stat),
      version: [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':'),
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e
    return
  }
}

async function uniqueResources(folder: string, filename: string) {
  // Save with the final resource stem from the start. Chromium escapes
  // references inside HTML, CSS and frames, including relative URLs.
  const base = fit(parse(filename).name)
  for (let i = 0; i < 1000; i++) {
    const stem = i ? base + ' (' + i + ')' : base
    const files = stem + '_files'
    if (!(await stamp(join(folder, files)))) return { stem, files }
  }
  throw Error('Choose a different name for this page.')
}

const changed = 'The destination changed while saving. Choose it again.'
export async function publishNew(from: string, to: string) {
  try {
    await link(from, to)
  } catch (error) {
    // Removable volumes need not support hard links.
    if (
      !['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'ENOSYS'].includes(
        (error as NodeJS.ErrnoException).code ?? '',
      )
    )
      throw error
    await copyFile(from, to, constants.COPYFILE_EXCL)
  }
}

// Never let an interrupted Chromium save truncate the chosen document.
// The private scratch directory is on the destination volume. Reserve a
// new resource folder exclusively and expose the document last.
export async function saveArchive(
  destination: string,
  format: PageFormat,
  serialize: (path: string, format: PageFormat) => Promise<void>,
  current: () => boolean,
) {
  if (pageFormat(destination, format) !== format)
    throw Error('Choose a webpage filename with a matching extension.')
  return stage(destination, format === 'HTMLComplete', false, (path) => serialize(path, format), current)
}

export function saveDocumentCopy(
  destination: string,
  title: string,
  copy: (path: string) => Promise<void>,
  current: () => boolean,
  original?: string,
) {
  const ext = extname(title).toLowerCase()
  if (!ext || extname(destination).toLowerCase() !== ext)
    throw Error('Keep the original file extension when saving this document.')
  return stage(destination, false, true, copy, current, original)
}

async function stage(
  destination: string,
  includeAssets: boolean,
  allowEmpty: boolean,
  write: (path: string) => Promise<void>,
  current: () => boolean,
  original?: string,
) {
  const check = () => {
    if (!current()) throw Error('The page changed before it could be saved.')
  }
  if (!isAbsolute(destination) || basename(destination).startsWith('.'))
    throw Error('Choose a visible file for the saved page.')
  const folder = dirname(destination)
  const before = await stamp(destination)
  // Case, Unicode normalization and parent aliases can all spell the
  // original's path differently on a Mac. Compare the selected file itself.
  if (original && before?.identity === original) throw Error('Choose a new file for the copy.')
  if (before && !before.file) throw Error('Choose a regular file for this page.')
  const extra = includeAssets ? await uniqueResources(folder, destination) : undefined
  const work = await mkdtemp(join(folder, '.arc-page-'))
  let resources: string | undefined
  let committed = false
  let folderIdentity = ''
  const entries: SavedResources['entries'] = []
  const created: [string, string][] = []
  try {
    const output = join(work, extra ? extra.stem + '.html' : basename(destination))
    check()
    await write(output)
    check()
    const result = await stamp(output)
    if (!result?.file || (!allowEmpty && !result.bytes))
      throw Error('The browser could not save this page.')
    let bytes = result.bytes
    if (extra) {
      const assets = join(work, extra.files)
      if ((await stamp(assets))?.dir) {
        const members = await readdir(assets, { withFileTypes: true })
        if (members.some((entry) => !entry.isFile())) throw Error('Unexpected webpage resources.')
        if (members.length) {
          const path = join(folder, extra.files)
          await mkdir(path, { mode: 0o700 })
          resources = path
          const directory = await stamp(path)
          if (!directory?.dir) throw Error(changed)
          folderIdentity = directory.identity
          for (const entry of members) {
            check()
            const target = join(path, entry.name)
            await publishNew(join(assets, entry.name), target)
            const item = await stamp(target)
            if (!item?.file) throw Error(changed)
            created.push([target, item.version])
            if (members.length < maxResources) entries.push({ name: entry.name, version: item.tag })
            bytes += item.bytes
          }
        }
      }
    }
    check()
    if (before) {
      if ((await stamp(destination))?.version !== before.version) throw Error(changed)
      check()
      await rename(output, destination)
    } else await publishNew(output, destination)
    committed = true
    const file = await stamp(destination).catch(() => undefined)
    const manifest: SavedResources | undefined =
      file?.file && resources && entries.length
        ? {
            document: file.identity,
            version: file.tag,
            folder: basename(resources),
            folderIdentity,
            entries,
          }
        : undefined
    return { bytes, resources, manifest, fileVersion: file?.file ? file.tag : undefined }
  } finally {
    if (!committed && resources) {
      // Only remove files we published and that have not since changed.
      for (const [path, version] of created)
        if ((await stamp(path).catch(() => undefined))?.version === version)
          await unlink(path).catch(() => {})
      await rmdir(resources).catch(() => {})
    }
    await rm(work, { recursive: true, force: true }).catch(() => {})
  }
}
