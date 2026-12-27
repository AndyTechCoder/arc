import {
  constants,
  fstatSync,
  closeSync,
  openSync,
  readSync,
  lstatSync,
  readdirSync,
  realpathSync,
  type Stats,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { dict, type Dict } from '../../shared/arcFormat'

export const MB = 1024 * 1024
export class SwitchError extends Error {}
const textDecoder = new TextDecoder('utf-8', { fatal: true })
export function label(raw: unknown, max = 120) {
  return typeof raw === 'string'
    ? raw
        .replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ')
        .trim()
        .slice(0, max)
    : ''
}
export function regularComponent(part: string) {
  return (
    typeof part === 'string' &&
    part.length > 0 &&
    part.length <= 255 &&
    part !== '.' &&
    part !== '..' &&
    !/[/\\:\p{Cc}\p{Bidi_Control}]/u.test(part)
  )
}
export function directoryName(part: string) {
  return (
    regularComponent(part) &&
    !part.startsWith('.') &&
    part === part.trim() &&
    !['System Profile', 'Guest Profile', 'Crashpad', 'ShaderCache', 'Safe Browsing'].includes(part)
  )
}

// A display label may be shortened or supplied by the user in the standalone
// picker. Assigning activity automatically needs the full, exact directory.
export function activityDirectory(key: unknown) {
  if (typeof key === 'string') return directoryName(key) ? key : undefined
  const raw = dict(key)
  if (Object.hasOwn(raw, 'profile') || Object.hasOwn(raw, 'profileID')) return
  if (Object.hasOwn(raw, 'default'))
    return raw.default === true &&
      !Object.hasOwn(raw, 'custom') &&
      !Object.hasOwn(raw, 'directoryBasename')
      ? 'Default'
      : undefined
  const custom = dict(raw.custom)
  const names = [
    raw.directoryBasename,
    custom.directoryBasename,
    dict(custom._0).directoryBasename,
  ].filter((n) => n !== undefined)
  const [name] = names
  return names.length === 1 &&
    typeof name === 'string' &&
    directoryName(name) &&
    !(name === 'Default' && Object.hasOwn(raw, 'custom'))
    ? name
    : undefined
}

export function sameFile(x: Stats, y: Stats) {
  return (
    x.dev === y.dev &&
    x.ino === y.ino &&
    x.size === y.size &&
    x.mtimeMs === y.mtimeMs &&
    x.ctimeMs === y.ctimeMs
  )
}
export function readRegular(path: string, limit: number) {
  const original = lstatSync(path, { throwIfNoEntry: false })
  if (!original) return
  if (!original.isFile() || original.size > limit)
    throw new SwitchError('This source file is too large or is not a regular file.')
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    if (!sameFile(fstatSync(file), original))
      throw new SwitchError('A source file changed. Quit Arc and try again.')
    const bytes = Buffer.alloc(original.size)
    let n = 0
    while (n < bytes.length) {
      const count = readSync(file, bytes, n, bytes.length - n, null)
      if (!count) break
      n += count
    }
    if (n !== bytes.length || !sameFile(fstatSync(file), original))
      throw new SwitchError('A source file changed. Quit Arc and try again.')
    return bytes
  } finally {
    closeSync(file)
  }
}

// All callers supply known file names. Untrusted identifiers are single
// components, never paths. The selected folder may be a copy or a mounted
// read-only volume. Nothing, even a temporary SQLite sidecar, belongs here.
export class SourceFolder {
  readonly root: string
  private remaining = 384 * MB
  readonly problems: string[] = []
  constructor(path: string) {
    if (!lstatSync(path).isDirectory())
      throw new SwitchError('Choose Arc’s application support folder or a copy of it.')
    this.root = realpathSync(path)
  }
  problem(what: string) {
    if (!this.problems.includes(what) && this.problems.length < 100) this.problems.push(what)
  }
  path(parts: string[], kind: 'file' | 'dir' = 'file') {
    let path = this.root
    for (const [index, part] of parts.entries()) {
      if (!regularComponent(part)) throw new SwitchError('An unexpected file name was skipped.')
      path = join(path, part)
      const stat = lstatSync(path, { throwIfNoEntry: false })
      if (!stat) return
      if (index === parts.length - 1 && kind === 'file' ? !stat.isFile() : !stat.isDirectory())
        throw new SwitchError('Aliases, links and special files are skipped.')
    }
    // A parent directory may have changed since lstat.
    if (realpathSync(path) !== path)
      throw new SwitchError('The selected folder changed. Please select it again.')
    return path
  }
  filenames(parts: string[]) {
    const dir = this.path(parts, 'dir')
    if (!dir) return []
    return readdirSync(dir, { withFileTypes: true })
      .filter((x) => x.isFile() && regularComponent(x.name))
      .map((x) => x.name)
      .sort()
  }
  directories(parts: string[]) {
    const dir = this.path(parts, 'dir')
    if (!dir) return []
    return readdirSync(dir, { withFileTypes: true })
      .filter((x) => x.isDirectory() && regularComponent(x.name))
      .map((x) => x.name)
      .sort()
  }
  bytes(parts: string[], limit = 16 * MB) {
    const path = this.path(parts)
    if (!path) return
    const raw = readRegular(path, Math.min(limit, this.remaining))
    if (raw) this.remaining -= raw.length
    return raw
  }
  text(parts: string[], limit?: number) {
    const buffer = this.bytes(parts, limit)
    return buffer && textDecoder.decode(buffer)
  }
  optional<T>(title: string, read: () => T) {
    try {
      return read()
    } catch (error) {
      this.problem(
        title + ' · ' + (error instanceof SwitchError ? error.message : 'Couldn’t read this file.'),
      )
      return undefined
    }
  }
  json(path: string[], max?: number, display = path.at(-1)!): Dict {
    return (
      this.optional(display, () => {
        const s = this.text(path, max)
        if (s === undefined) return {}
        const obj: unknown = JSON.parse(s)
        if (!obj || typeof obj !== 'object' || Array.isArray(obj))
          throw new SwitchError('Unrecognized file format.')
        return dict(obj)
      }) ?? {}
    )
  }
  knownProfile(raw: string) {
    if (!directoryName(raw)) return
    return this.path(['User Data', raw], 'dir')
  }
  isStandard(path: string) {
    try {
      // On a case-insensitive volume a Finder selection can have a different
      // spelling. Compare the directory itself before reading live preferences.
      const selected = lstatSync(this.root)
      const standard = lstatSync(realpathSync(resolve(path)))
      return (
        selected.isDirectory() &&
        standard.isDirectory() &&
        selected.dev === standard.dev &&
        selected.ino === standard.ino
      )
    } catch {
      return false
    }
  }
}
