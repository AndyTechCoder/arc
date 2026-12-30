import { lstatSync, type BigIntStats } from 'node:fs'
import { directoryName, SourceFolder } from './files'

export function selectedFileStamp(stat: BigIntStats) {
  return [stat.dev, stat.ino, stat.size, stat.ctimeNs, stat.mtimeNs].join('/')
}

// Capture identity only. The switch worker may read search shortcuts in
// this database, but never opens the address tables. Only the protected
// manager can ask for those after an explicit selection and unlock.
export function webDataFile(files: SourceFolder, directory: string) {
  if (!directoryName(directory)) return
  try {
    const path = files.path(['User Data', directory, 'Web Data'])
    if (!path) return
    const stat = lstatSync(path, { bigint: true })
    if (!stat.isFile() || stat.nlink !== 1n || !stat.size || stat.size > 1024n ** 3n) return
    for (const suffix of ['-wal', '-journal']) {
      const log = lstatSync(path + suffix, { throwIfNoEntry: false })
      if (log && (!log.isFile() || log.size)) return
    }
    return { path, stamp: selectedFileStamp(stat) }
  } catch {
    // The manual file picker stays available for a missing or offline copy.
    return
  }
}

export function unchangedWebData(root: string, directory: string, stamp: string) {
  try {
    const files = new SourceFolder(root)
    if (files.root !== root) return
    const file = webDataFile(files, directory)
    return file?.stamp === stamp ? file.path : undefined
  } catch {
    return
  }
}
