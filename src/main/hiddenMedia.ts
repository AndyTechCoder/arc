import { createHash } from 'node:crypto'
import { posix } from 'node:path'
import { fileURLToPath } from 'node:url'

// Imported exclusions name paths, unlike the identity of a file hidden in
// this app. Never consult the file system to resolve an imported string.
export function hiddenPathKey(path: string, directory = false) {
  return (
    (directory ? 'd' : 'f') +
    createHash('sha256').update(posix.normalize(path).replace(/\/$/, '').normalize('NFC')).digest('hex')
  )
}
export function importedPathKey(value: unknown, directory: boolean) {
  if (typeof value !== 'string' || value.length > 8192 || /[\u0000-\u001f]/.test(value)) return
  let path = value
  if (/^file:\/\//i.test(path)) {
    try {
      const url = new URL(path)
      if (url.hostname || url.search || url.hash) return
      path = fileURLToPath(url, { windows: false })
    } catch {
      return
    }
  }
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.length > 4096 ||
    path.includes('\0') ||
    path.split('/').includes('..') ||
    posix.normalize(path) === '/' ||
    (!directory && path.endsWith('/'))
  )
    return
  return hiddenPathKey(path, directory)
}

export function validHiddenPaths(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((v): v is string => typeof v === 'string' && /^[df][0-9a-f]{64}$/.test(v))
    : []
}

// A custom screenshot folder may sit inside a hidden directory. Only walk
// the components of a folder the user already picked in this app.
export function hiddenDirectory(keys: ReadonlySet<string>, directory: string) {
  if (!keys.size) return false
  let path = posix.resolve(directory)
  while (path !== '/') {
    if (keys.has(hiddenPathKey(path, true))) return true
    path = posix.dirname(path)
  }
  return false
}
