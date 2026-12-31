import { lstat, link, open, unlink, type FileHandle } from 'node:fs/promises'
import { constants, type BigIntStats } from 'node:fs'
import { basename, dirname, parse, join } from 'node:path'
import { plainLabel, pinNames } from '../shared/tidy'

export interface NameInput {
  filename: string
  title: string
  host: string
}

const supported =
  /^\.(?:pdf|txt|md|csv|rtf|docx|xlsx|pptx|odt|ods|odp|png|jpe?g|heic|avif|gif|webp|tiff?|mp4|m4a|mp3|wav|mov|webm|flac|zip)$/i
const forbidden = /[\\/:*?"<>|\p{Cc}\p{Cf}\p{Cs}]/u
export const reservedDownloadName = /^(?:con|prn|aux|nul|com\d|lpt\d)(?:[. ]|$)/i
const opaque =
  /^(?:(?:img|image|screenshot|download|untitled|file|document|attachment|report|invoice|statement|receipt|scan|export|data|photo|dsc)[ _-]*\d*|[0-9a-f_-]{10,}|\d+)$/i
const generic =
  /^(?:sign in|login|inbox|untitled|home|download|file|attachment|document|new tab|blank page)$/i

export function nameInput(filename: string, title: string, host: string): NameInput | undefined {
  const { name, ext } = parse(filename)
  if (
    !name ||
    name.startsWith('.') ||
    !supported.test(ext) ||
    forbidden.test(filename) ||
    reservedDownloadName.test(name) ||
    basename(filename) !== filename ||
    filename.length > 244
  )
    return
  return { filename, title: plainLabel(title, 512), host: plainLabel(host, 255) }
}

function validatedStem(value: unknown) {
  if (typeof value !== 'string' || forbidden.test(value) || value.includes('.')) return
  const name = value.normalize('NFC').replace(/\s+/gu, ' ').trim()
  if (
    !/[\p{L}\p{N}]/u.test(name) ||
    reservedDownloadName.test(name) ||
    generic.test(name) ||
    name.startsWith('-') ||
    Buffer.byteLength(name) > 170 ||
    name.length > 100
  )
    return
  return name
}

// The extension always comes from the completed file, never the model or
// the page. Give priority to specific names and keep useful identifiers.
export function downloadName(input: NameInput, result?: Record<string, unknown>) {
  const { name, ext } = parse(input.filename)
  const base = name.replace(/ \(\d+\)$/, '')
  let proposed = validatedStem(result?.newName)
  if (!proposed) {
    if (opaque.test(base)) {
      const title = pinNames(input).filtered
      if (!title || opaque.test(title) || /:\/\/|@/.test(title)) return
      const words = title
        .replace(/[^\p{L}\p{M}\p{N} '’&()–-]/gu, ' ')
        .trim()
        .split(/\s+/)
      const tag = base.match(/^(?:receipt|invoice|statement|report)\b/i)?.[0]
      if (tag && !words.some((w) => w.toLowerCase() === tag.toLowerCase())) words.unshift(tag)
      proposed = validatedStem(words.slice(0, 4).join(' '))
    } else {
      let clean = base
      if (/^(?:codeload\.)?github\.com$/i.test(input.host) && /^\.zip$/i.test(ext))
        clean = clean.replace(/-(?:main|master)$/i, ' Repository')
      if (clean === base && !/[_-]/.test(clean)) return
      clean = clean.replace(/[_-]+/g, ' ').trim()
      if (clean.split(/\s+/).length > 10) return
      proposed = validatedStem(
        clean.replace(
          /(^| )(\p{Ll})(?=\p{Ll}|\b)/gu,
          (_, prefix: string, c: string) => prefix + c.toUpperCase(),
        ),
      )
    }
  }
  if (!proposed || proposed.toLowerCase() === base.normalize('NFC').toLowerCase()) return
  return proposed + ext
}

export async function fileStamp(path: string, bytes?: number) {
  const s = await lstat(path, { bigint: true }).catch(() => undefined)
  if (s?.isFile() && s.nlink === 1n && (bytes === undefined || Number(s.size) === bytes)) return s
  return undefined
}

function sameFile(reference: BigIntStats, value: BigIntStats | undefined, count: bigint) {
  return (
    value?.isFile() &&
    value.dev === reference.dev &&
    value.ino === reference.ino &&
    value.nlink === count &&
    value.size === reference.size &&
    value.mtimeNs === reference.mtimeNs
  )
}

export interface DownloadReference {
  stamp: BigIntStats
  handle: FileHandle
}

// File numbers can be reused before the next filesystem timestamp tick.
// Keep the original open from the start of Tidy Downloads through Revert.
// Only inspect metadata. Never read or pass the contents to the name model.
export async function retainDownload(
  path: string,
  bytes?: number,
): Promise<DownloadReference | undefined> {
  const stamp = await fileStamp(path, bytes)
  if (!stamp) return
  const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const handle = await open(path, flags).catch(() => undefined)
  if (!handle) return
  const held = await handle.stat({ bigint: true }).catch(() => undefined)
  if (held && sameFile(stamp, held, 1n) && held.ctimeNs === stamp.ctimeNs) return { stamp, handle }
  await handle.close()
  return undefined
}

export interface RenamedFile {
  path: string
  reference?: DownloadReference
}

// fs.rename would silently overwrite a file that arrived during the
// suggestion. Hard-link first in the same directory. Unsupported volumes
// keep the original. This preserves inode, quarantine and Finder metadata.
export async function moveDownload(
  path: string,
  file: DownloadReference,
  filename: string,
  current: () => boolean,
  inUse: (path: string) => boolean,
  revert = false,
): Promise<RenamedFile | undefined> {
  const { name, ext } = parse(filename)
  if (!nameInput(filename, '', '') || parse(path).ext !== ext) return
  const { stamp: reference, handle } = file
  const [source, held] = await Promise.all([
    fileStamp(path),
    handle.stat({ bigint: true }).catch(() => undefined),
  ])
  if (
    !source ||
    !sameFile(reference, source, 1n) ||
    source.ctimeNs !== reference.ctimeNs ||
    !sameFile(reference, held, 1n)
  )
    return
  const inspect = (file: string) => lstat(file, { bigint: true }).catch(() => undefined)
  for (let i = 0; i <= (revert ? 0 : 100); i++) {
    const to = join(dirname(path), i ? name + ' (' + i + ')' + ext : filename)
    if (!current() || inUse(path)) return
    if (inUse(to)) continue
    try {
      await link(path, to)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue
      return
    }
    let committed = false
    try {
      const [from, target] = await Promise.all([inspect(path), inspect(to)])
      if (
        !sameFile(reference, from, 2n) ||
        !sameFile(reference, target, 2n) ||
        !current() ||
        inUse(to) ||
        inUse(path)
      )
        return
      await unlink(path)
      committed = true
      const stamp = await fileStamp(to)
      return {
        path: to,
        reference: stamp && sameFile(reference, stamp, 1n) ? { stamp, handle } : undefined,
      }
    } catch {
      return
    } finally {
      if (!committed) {
        const [from, target] = await Promise.all([inspect(path), inspect(to)])
        if (sameFile(reference, from, 2n) && sameFile(reference, target, 2n))
          await unlink(to).catch(() => {})
      }
    }
  }
  return undefined
}
