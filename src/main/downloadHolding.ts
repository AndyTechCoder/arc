import { mkdtempSync, rmSync } from 'node:fs'
import { lstat, mkdtemp, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { publishNew } from './pageArchive'
import { fileStamp } from './downloadRename'

export interface DownloadTarget {
  path: string
  replace?: string
}

// A native Save panel can authorize replacement. An automatic filename
// can only ever create a new file.
export async function chosenDownload(path: string): Promise<DownloadTarget> {
  const stat = await lstat(path, { bigint: true }).catch((e) => {
    if (e.code !== 'ENOENT') throw e
    return undefined
  })
  if (!stat) return { path }
  if (!stat.isFile() || stat.nlink !== 1n) throw Error('Choose a regular file.')
  return { path, replace: [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size].join(':') }
}

const holding = new Set<string>()
let cleanupInstalled = false
function discardDirectory(directory: string) {
  if (!holding.has(directory)) return
  try {
    rmSync(directory, { recursive: true, force: true })
    holding.delete(directory)
  } catch {
    // A pending writer may still have the file open. Retry on exit.
  }
}

// Electron requires a synchronous target in will-download. Even a paused
// item can finish if Chromium already has the bytes. Keep them private
// until consent, and never retry the original POST or object URL.
export function holdDownload(root: string, filename: string) {
  if (holding.size >= 100) throw Error('Too many pending downloads.')
  if (!filename || basename(filename) !== filename || filename === '.' || filename === '..')
    throw Error('Invalid download name.')
  if (!cleanupInstalled) {
    cleanupInstalled = true
    process.once('exit', () => holding.forEach(discardDirectory))
  }
  const directory = mkdtempSync(join(root, 'arc-pending-'))
  holding.add(directory)
  const path = join(directory, filename)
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
    if (retiring || !(await fileStamp(path, bytes)) || !current()) throw Error('Download unavailable.')
    if (!target.replace) {
      await publishNew(path, target.path)
      return
    }
    const scratch = await mkdtemp(join(dirname(target.path), '.arc-download-'))
    try {
      const prepared = join(scratch, basename(target.path))
      await publishNew(path, prepared)
      const now = await chosenDownload(target.path)
      if (!current() || now.replace !== target.replace)
        throw Error('The destination changed during the download.')
      await rename(prepared, target.path)
    } finally {
      await rm(scratch, { recursive: true, force: true }).catch(() => {})
    }
  }
  return { path, discard, publish }
}
