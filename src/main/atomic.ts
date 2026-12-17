import { renameSync, writeFileSync, openSync, closeSync, fsyncSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

export function atomicWrite(filename: string, content: string | Buffer) {
  // Each writer owns a private sibling. A flush during teardown must never
  // rename or truncate a different save's intermediate file.
  const temporary = filename + '.' + randomUUID() + '.writing'
  const fd = openSync(temporary, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, content)
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
    renameSync(temporary, filename)
  } catch (error) {
    try {
      unlinkSync(temporary)
    } catch {
      /* Keep the original write error. */
    }
    throw error
  }
}
