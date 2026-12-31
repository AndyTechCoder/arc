import { lstatSync, mkdtempSync, rmSync, rmdirSync } from 'node:fs'
import { lstat, mkdtemp, rename, rm } from 'node:fs/promises'
import { basename, dirname, join, parse } from 'node:path'
import { publishNew } from './pageArchive'
import { sameDirectory, type Directory } from './downloadDirectory'
import { fileStamp } from './downloadRename'

// Compare in-flight claims before Chromium has created any files. On
// the Mac two spellings can refer to the same entry in the Finder.
export function downloadSlot(path: string, platform = process.platform) {
  return platform === 'darwin' || platform === 'win32' ? path.normalize('NFC').toLowerCase() : path
}

// The filename limit applies to a single path component. Keep the final
// extension intact and make room for the counter before reserving a name.
// Linux counts bytes. Finder and Windows count UTF-16 code units.
function componentLength(text: string) {
  return process.platform === 'linux' ? Buffer.byteLength(text) : text.length
}

function fitName(name: string, ext: string, suffix = '', limit = 255) {
  const end = suffix + ext
  const room = limit - componentLength(end)
  if (componentLength(name) <= room) return name + end
  // Never cut an extension into a different file type.
  if (room < 1) return 'Download' + suffix
  const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  let remaining = room
  let stem = ''
  for (const { segment } of characters.segment(name)) {
    remaining -= componentLength(segment)
    if (remaining < 0) break
    stem += segment
  }
  return (stem.replace(/[.\s]+$/g, '') || '_') + end
}

function occupied(path: string) {
  try {
    return !!lstatSync(path, { throwIfNoEntry: false })
  } catch {
    // Refuse to overwrite on publication even if the lookup failed.
    return false
  }
}

export function freeDownloadPath(directory: string, filename: string, active: string[]) {
  const safe =
    basename(filename)
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
      .replace(/^[.\s]+|[.\s]+$/g, '') || 'Download'
  const { name, ext } = parse(safe)
  const reserved = new Set(active.filter(Boolean).map((path) => downloadSlot(path)))
  for (let i = 0; ; i++) {
    const path = join(directory, fitName(name, ext, i ? ' (' + i + ')' : ''))
    if (!reserved.has(downloadSlot(path)) && !occupied(path) && !occupied(path + '.crdownload'))
      return path
  }
}

export interface DownloadTarget {
  path: string
  replace?: string
  parent?: Directory
}

// A native Save panel can authorize replacement. An automatic filename
// can only ever create a new file.
export async function chosenDownload(path: string, parent?: Directory): Promise<DownloadTarget> {
  if (parent && (dirname(path) !== parent.path || !(await sameDirectory(parent))))
    throw Error('The destination folder changed.')
  const stat = await lstat(path, { bigint: true }).catch((e) => {
    if (e.code !== 'ENOENT') throw e
    return undefined
  })
  const target: DownloadTarget = parent ? { path, parent } : { path }
  if (!stat) return target
  if (!stat.isFile() || stat.nlink !== 1n) throw Error('Choose a regular file.')
  return { ...target, replace: [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':') }
}

// An automatic transfer writes beside its destination to keep the bytes
// and Mac file metadata on the same volume. Never publish from or remove
// a directory that has been moved or replaced in the meantime.
type Pending = { dev: bigint; ino: bigint; file: string; besideDestination: boolean }
const holding = new Map<string, Pending>()
let cleanupInstalled = false
function original(directory: string, slot: Pending) {
  const now = lstatSync(directory, { bigint: true, throwIfNoEntry: false })
  return now?.isDirectory() && now.dev === slot.dev && now.ino === slot.ino
}
function discardDirectory(directory: string) {
  const slot = holding.get(directory)
  if (!slot) return
  try {
    if (original(directory, slot)) {
      if (slot.besideDestination) {
        rmSync(slot.file, { force: true })
        rmSync(slot.file + '.crdownload', { force: true })
        try {
          rmdirSync(directory)
        } catch (error) {
          // A user can also put a new file beside the transfer.
          if ((error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') throw error
        }
      } else rmSync(directory, { recursive: true, force: true })
    }
    holding.delete(directory)
  } catch {
    // A pending writer may still have the file open. Retry on exit.
  }
}

// Electron requires a synchronous target in will-download. Even a paused
// item can finish if Chromium already has the bytes. Keep them private
// until consent, and never retry the original POST or object URL.
export function holdDownload(root: string, filename: string, besideDestination = false) {
  if (holding.size >= 100) throw Error('Too many pending downloads.')
  if (!filename || basename(filename) !== filename || filename === '.' || filename === '..')
    throw Error('Invalid download name.')
  if (!cleanupInstalled) {
    cleanupInstalled = true
    process.once('exit', () => {
      for (const directory of holding.keys()) discardDirectory(directory)
    })
  }
  const directory = mkdtempSync(join(root, besideDestination ? '.arc-download-' : 'arc-pending-'))
  // Chromium may append .crdownload while writing in the private folder.
  const { name, ext } = parse(filename)
  const path = join(directory, fitName(name, ext, '', 255 - '.crdownload'.length))
  const { dev, ino } = lstatSync(directory, { bigint: true })
  const slot = { dev, ino, file: path, besideDestination }
  holding.set(directory, slot)
  let retiring = false
  function discard(cancelled = false) {
    if (retiring || !holding.has(directory)) return
    if (!cancelled) return discardDirectory(directory)
    // Electron emits "done" synchronously on cancellation. Chromium's
    // file task can still be creating the target directory. Leave the
    // private directory in place until the writer has drained, so that
    // cleanup never needs to remove a newly created path by name.
    retiring = true
    const retire = (remaining: number) => {
      discardDirectory(directory)
      if (remaining && holding.has(directory)) setTimeout(() => retire(remaining - 1), 500).unref()
    }
    setTimeout(() => retire(3), 250).unref()
  }
  async function publish(target: DownloadTarget, bytes: number, current: () => boolean) {
    if (
      retiring ||
      holding.get(directory) !== slot ||
      !original(directory, slot) ||
      !(await fileStamp(path, bytes)) ||
      (target.parent && !(await sameDirectory(target.parent))) ||
      !current() ||
      !original(directory, slot)
    )
      throw Error('Download unavailable.')
    if (!target.replace) {
      await publishNew(path, target.path)
      return
    }
    const scratch = await mkdtemp(join(dirname(target.path), '.arc-download-'))
    try {
      const prepared = join(scratch, basename(target.path))
      await publishNew(path, prepared)
      const now = await chosenDownload(target.path, target.parent)
      if (!current() || now.replace !== target.replace)
        throw Error('The destination changed during the download.')
      await rename(prepared, target.path)
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => {})
    }
  }
  return { path, discard, publish }
}
