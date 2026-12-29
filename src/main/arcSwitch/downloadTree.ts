import type { BigIntStats } from 'node:fs'
import { lstat, opendir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { archiveIdentity } from '../archiveResources'
import { downloadKey } from './downloadNames'

export interface DownloadScan {
  subfolders?: boolean
  onFolder?: (count: number) => void
  onFile?: (current: number, total: number, percent?: number) => void
}

export class FolderLimit extends Error {
  constructor() {
    super('Choose a smaller folder or turn off Include subfolders.')
  }
}

interface Directory {
  path: string
  identity: string
  device: bigint
  depth: number
  parent?: Directory
}

const asDirectory = (path: string, stat: BigIntStats, parent?: Directory): Directory => ({
  path,
  identity: archiveIdentity(stat),
  device: stat.dev,
  depth: parent ? parent.depth + 1 : 0,
  parent,
})

// The file can keep its identity when a parent is replaced with a link to
// the old directory. Check the directory chain as well as the final file.
export async function sameDirectory(folder: Directory): Promise<boolean> {
  try {
    if (folder.parent && !(await sameDirectory(folder.parent))) return false
    const stat = await lstat(folder.path, { bigint: true })
    return (
      stat.isDirectory() &&
      archiveIdentity(stat) === folder.identity &&
      (folder.parent !== undefined || (await realpath(folder.path)) === folder.path)
    )
  } catch {
    return false
  }
}

export interface DownloadCandidate {
  key: string
  path: string
  parent: Directory
}

// Only descend into ordinary folders. Never treat a Mac package as a
// collection of downloads. Directory names come from the chooser and
// directory entries, never from imported paths.
const packageFolder =
  /\.(?:app|appex|bundle|pkg|mpkg|framework|plugin|kext|sparsebundle|photoslibrary|photolibrary|musiclibrary|imovielibrary|pages|numbers|key|rtfd|xcodeproj|xcworkspace)$/i

// Hold the identity from the chooser before any asynchronous paging
// through the Profile's download history.
export async function downloadRoot(folder: string) {
  const stat = await lstat(folder, { bigint: true })
  if (!stat.isDirectory()) throw Error('Choose a folder.')
  return asDirectory(await realpath(folder), stat)
}

export async function downloadCandidates(
  root: Directory,
  names: ReadonlyMap<string, unknown>,
  valid: () => boolean,
  options: DownloadScan,
) {
  const current = () => sameDirectory(root)
  if (!(await current())) throw Error('The folder changed.')
  const pending = [root]
  const paths: DownloadCandidate[] = []
  let entries = 0
  for (let i = 0; names.size && i < pending.length; i++) {
    if (!valid()) return
    const parent = pending[i]
    if (options.subfolders) options.onFolder?.(i + 1)
    if (!valid()) return
    if (!(await sameDirectory(parent))) throw Error('The folder changed.')
    const directory = await opendir(parent.path)
    // Canonically equivalent names in the same folder can coexist on a
    // case-sensitive disk. Keep other folders separate for verification.
    const files = new Map<string, string | undefined>()
    for await (const entry of directory) {
      if (!valid()) return
      if (options.subfolders && ++entries > 150000) throw new FolderLimit()
      const key = downloadKey(entry.name)
      if (!key) continue
      if (entry.isFile() && names.has(key)) {
        files.set(key, files.has(key) ? undefined : join(parent.path, entry.name))
      }
      if (!options.subfolders || !entry.isDirectory() || packageFolder.test(key)) continue
      if (parent.depth >= 8 || pending.length >= 2500) throw new FolderLimit()
      const path = join(parent.path, entry.name)
      const child = await lstat(path, { bigint: true })
      if (child.isDirectory() && child.dev === root.device)
        pending.push(asDirectory(path, child, parent))
    }
    if (!(await sameDirectory(parent))) throw Error('The folder changed.')
    for (const [key, path] of files) if (path) paths.push({ key, path, parent })
  }
  return { root: root.path, current, paths, subfolders: pending.length - 1 }
}
