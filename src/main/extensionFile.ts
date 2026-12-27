import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { join } from 'node:path'

// The root comes from Electron's extension or Profile, never from an
// extension message. Check each segment, then bind the read to the same
// regular file. A file that grows during the read cannot lift the limit.
export function extensionFile(directory: string, relative: string, limit: number) {
  const parts = relative.split('/')
  if (parts.length > 32 || parts.some((p) => !p || p === '.' || p === '..' || /[\x00-\x1f\\:]/.test(p)))
    return
  try {
    let path = realpathSync(directory)
    for (const part of parts) {
      path = join(path, part)
      if (lstatSync(path).isSymbolicLink()) return
    }
    const before = lstatSync(path, { bigint: true })
    if (!before.isFile() || before.nlink !== 1n || before.size > limit || realpathSync(path) !== path)
      return
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const now = fstatSync(fd, { bigint: true })
      if (
        !now.isFile() ||
        now.dev !== before.dev ||
        now.ino !== before.ino ||
        now.size !== before.size ||
        now.nlink !== 1n
      )
        return
      const data = Buffer.alloc(Number(now.size))
      for (let offset = 0; offset < data.length;) {
        const n = readSync(fd, data, offset, data.length - offset, offset)
        if (!n) return
        offset += n
      }
      return data
    } finally {
      closeSync(fd)
    }
  } catch {
    return undefined
  }
}
