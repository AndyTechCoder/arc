import { promisify } from 'node:util'
import {
  writeFile,
  fsync,
  renameSync,
  writeFileSync,
  openSync,
  closeSync,
  fsyncSync,
  unlinkSync,
} from 'node:fs'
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

const writePart = promisify(writeFile)
const syncFile = promisify(fsync)

// Keep the same durable rename as a foreground save, but give Chromium
// the main thread between chunks of a large, immutable snapshot.
export async function atomicWriteInParts(
  filename: string,
  parts: Iterable<string | Buffer>,
  signal: AbortSignal,
) {
  if (signal.aborted) return
  const temporary = filename + '.' + randomUUID() + '.writing'
  const fd = openSync(temporary, 'wx', 0o600)
  const discard = () => {
    try {
      unlinkSync(temporary)
    } catch {
      // A cancellation may have already removed our sibling.
    }
  }
  // A synchronous final flush may be immediately followed by app exit.
  // Unlink the canceled file even when the pending write hasn't returned.
  signal.addEventListener('abort', discard, { once: true })
  let published = false
  try {
    try {
      for (const part of parts) {
        await writePart(fd, part)
        if (signal.aborted) return
      }
      await syncFile(fd)
    } finally {
      closeSync(fd)
    }
    if (signal.aborted) return
    renameSync(temporary, filename)
    published = true
  } finally {
    signal.removeEventListener('abort', discard)
    if (!published) discard()
  }
}
