import type { BigIntStats } from 'node:fs'
import { lstat, mkdir, realpath, rmdir } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { archiveIdentity } from './archiveResources'
import { reservedDownloadName } from './downloadRename'

export interface Directory {
  path: string
  identity: string
  device: bigint
  depth: number
  parent?: Directory
}

export const asDirectory = (path: string, stat: BigIntStats, parent?: Directory): Directory => ({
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

export const packageFolder =
  /\.(?:app|appex|bundle|pkg|mpkg|framework|plugin|kext|sparsebundle|photoslibrary|photolibrary|musiclibrary|imovielibrary|pages|numbers|key|rtfd|xcodeproj|xcworkspace|prefpane|workflow|action|service|component|xpc|saver|vst|vst3|scptd|qlgenerator|playground|wdgt)$/i

// Capture the original folder before waiting on a chooser or reading files.
export async function downloadRoot(folder: string) {
  const stat = await lstat(folder, { bigint: true })
  if (!stat.isDirectory()) throw Error('Choose a folder.')
  return asDirectory(await realpath(folder), stat)
}

// Preserve folder structure only for an explicitly requested download.
// Chromium and the extension never choose an absolute filesystem path.
export function visibleName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() === value &&
    !!value &&
    !/^[.]|[.]$|[\\/:*?"<>|\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) &&
    !reservedDownloadName.test(value) &&
    !/\.(?:local|lnk|scf|url|\{.*\})$/i.test(value) &&
    value.isWellFormed() &&
    Buffer.byteLength(value) <= 220
  )
}

function folderName(name: string) {
  const folded = name.normalize('NFKC')
  return (
    visibleName(name) && visibleName(folded) && !folded.startsWith('~') && !packageFolder.test(folded)
  )
}

export function suggestedFile(value: unknown) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 1024) return
  // Chromium makes percent signs literal underscores before validation.
  const parts = value.replaceAll('%', '_').split('/')
  const name = parts.pop()
  if (
    !visibleName(name) ||
    !visibleName(name.normalize('NFKC')) ||
    parts.length > 16 ||
    !parts.every(folderName)
  )
    return
  return parts.length ? { name, folders: parts } : { name }
}

// One prompt for the whole missing suffix. Do not recurse through links,
// recreate a missing Downloads root or follow a remounted volume.
export async function prepareDownloadFolders(
  base: string,
  parts: readonly string[],
  current: () => boolean,
  confirm: () => Promise<boolean>,
) {
  if (
    !isAbsolute(base) ||
    packageFolder.test(base) ||
    !parts.length ||
    parts.length > 16 ||
    !parts.every(folderName)
  )
    throw Error('Invalid download folder.')
  let directory = await downloadRoot(base)
  const created: Directory[] = []
  const discard = async () => {
    // Only undo our own empty directories in an unchanged parent chain.
    for (const entry of created.toReversed()) {
      if (!(await sameDirectory(entry))) break
      try {
        await rmdir(entry.path)
      } catch {
        break
      }
    }
  }
  try {
    for (const part of parts) {
      if (!current() || !(await sameDirectory(directory))) throw Error('The folder changed.')
      const path = join(directory.path, part)
      let stat = await lstat(path, { bigint: true }).catch((error) => {
        if (error.code !== 'ENOENT') throw error
      })
      const missing = !stat
      if (!stat) {
        if (!created.length && (!current() || !(await confirm()) || !current())) return
        if (!(await sameDirectory(directory)) || !current()) throw Error('The folder changed.')
        await mkdir(path, { mode: 0o700 })
        stat = await lstat(path, { bigint: true })
      }
      if (!stat.isDirectory() || stat.dev !== directory.device) throw Error('Choose an ordinary folder.')
      directory = asDirectory(path, stat, directory)
      if (missing) created.push(directory)
    }
    if (!current() || !(await sameDirectory(directory))) throw Error('The folder changed.')
    return { directory, discard }
  } catch (error) {
    await discard()
    throw error
  }
}
