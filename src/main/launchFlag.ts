import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs'

// Chromium needs these individual machine preferences before app.ready.
// Only '0' and '1' are stored, by atomicWrite. Don't follow links or read
// beyond one byte plus the overflow check, even if the file is replaced.
export function readLaunchFlag(
  file: string,
  { initial, invalid }: { initial: boolean; invalid: boolean },
) {
  try {
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.size !== 1 || stat.nlink !== 1) return invalid
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
    try {
      const current = fstatSync(fd)
      if (
        !current.isFile() ||
        current.nlink !== 1 ||
        current.ino !== stat.ino ||
        current.dev !== stat.dev
      )
        return invalid
      const bytes = Buffer.alloc(2)
      if (readSync(fd, bytes, 0, bytes.length, 0) !== 1) return invalid
      if (bytes[0] === 0x30) return false
      if (bytes[0] === 0x31) return true
      return invalid
    } finally {
      closeSync(fd)
    }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? initial : invalid
  }
}
