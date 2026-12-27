import { createHash, randomUUID } from 'node:crypto'
import { constants, readFileSync, watch, type Stats, type FSWatcher } from 'node:fs'
import { lstat, open, readdir } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, parse, resolve } from 'node:path'
import { hiddenPathKey, hiddenDirectory, validHiddenPaths } from './hiddenMedia'
import { atomicWrite } from './atomic'
import {
  imageFormats,
  sourceNames,
  type ComputerSource,
  type LibraryMedia,
  type LocalMedia,
  type MediaSource,
} from '../shared/libraryMedia'

type Preferences = { enabled: boolean; sources: MediaSource[]; hidden: string[]; ignored?: string[] }
const formats = new Map([
  ...imageFormats,
  ['mp4', 'video/mp4'],
  ['m4v', 'video/mp4'],
  ['mov', 'video/quicktime'],
  ['webm', 'video/webm'],
])
export interface MediaLocations {
  folders: () => Partial<Record<ComputerSource, string>>
  isScreenshot?: (path: string) => boolean
}
interface Entry {
  path: string
  version: string
  stable: string
  mime: string
  item: LocalMedia
}
function loadPreferences(path: string): Preferences {
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (data.version === 1 && Array.isArray(data.sources) && Array.isArray(data.hidden))
      return {
        enabled: data.enabled === true,
        sources: sourceNames.filter((s) => data.sources.includes(s)),
        ignored: validHiddenPaths(data.ignored),
        hidden: data.hidden
          .filter((s: unknown) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s))
          .slice(-10000),
      }
  } catch {
    /* New profiles and unreadable settings both start off. */
  }
  return { enabled: false, sources: sourceNames.slice(), hidden: [] }
}
function stableIdentity(info: Stats) {
  return createHash('sha256').update([info.dev, info.ino, info.birthtimeMs].join('/')).digest('hex')
}
function version(info: Stats) {
  return [info.dev, info.ino, info.birthtimeMs, info.size, info.mtimeMs, info.ctimeMs].join('/')
}
function safeFile(info: Stats) {
  return info.isFile() && info.nlink === 1 && info.size > 0 && !(info.mode & 0o111)
}

// A file extension alone must never turn unrelated local data into a preview or an open action.
export function matchesFormat(bytes: Buffer, mime: string) {
  if (bytes.length < 12) return false
  const magic = bytes.toString('latin1', 0, 12)
  switch (mime) {
    case 'image/png':
      return magic.startsWith('\x89PNG\r\n\x1a\n')
    case 'image/jpeg':
      return magic.startsWith('\xff\xd8\xff')
    case 'image/gif':
      return /^GIF8[79]a/.test(magic)
    case 'image/webp':
      return magic.startsWith('RIFF') && magic.slice(8) === 'WEBP'
    case 'video/webm':
      return magic.startsWith('\x1aE\xdf\xa3')
    case 'image/avif':
    case 'image/heic':
    case 'image/heif':
    case 'video/mp4':
    case 'video/quicktime':
      return magic.slice(4, 8) === 'ftyp'
    default:
      return false
  }
}

export class MediaIndex {
  private prefs: Preferences
  private ignored: ReadonlySet<string>
  private readonly preferences: string
  private files = new Map<string, Entry>()
  private blocked: ComputerSource[] = []
  private generation = 0
  private dirty = true
  private pending?: Promise<void>
  private observers = new Map<string, FSWatcher>()
  private abort = new AbortController()
  private debounce?: NodeJS.Timeout
  constructor(
    home: string,
    private readonly locations: MediaLocations,
    private readonly changed: () => void,
  ) {
    this.preferences = join(home, 'Media.json')
    this.prefs = loadPreferences(this.preferences)
    this.ignored = new Set(this.prefs.ignored)
  }

  private invalidate() {
    this.dirty = true
    clearTimeout(this.debounce)
    this.debounce = setTimeout(() => this.changed(), 180)
    this.debounce.unref()
  }
  private observe(path: string) {
    if (this.observers.has(path)) return
    try {
      const observer = watch(path, { persistent: false }, () => this.invalidate())
      this.observers.set(path, observer)
      observer.on('error', () => {
        observer.close()
        if (this.observers.get(path) === observer) this.observers.delete(path)
      })
    } catch {
      /* Manual refresh still works on filesystems without change events. */
    }
  }
  close() {
    this.generation++
    this.abort.abort()
    this.abort = new AbortController()
    clearTimeout(this.debounce)
    for (const observer of this.observers.values()) observer.close()
    this.observers.clear()
    this.files.clear()
    this.blocked = []
    this.dirty = true
    this.pending = undefined
  }
  private commit(prefs: Preferences) {
    atomicWrite(this.preferences, JSON.stringify({ version: 1, ...prefs }))
    this.close()
    this.prefs = prefs
    this.ignored = new Set(prefs.ignored)
    this.changed()
  }
  enable(enabled: boolean) {
    this.commit({ ...this.prefs, enabled })
  }
  exclude(exclusions: MediaSource[], paths: string[] = []) {
    const sources = this.prefs.sources.filter((s) => !exclusions.includes(s))
    const ignored = [...new Set([...this.ignored, ...validHiddenPaths(paths)])]
    if (sources.length !== this.prefs.sources.length || ignored.length !== this.ignored.size)
      this.commit({ ...this.prefs, sources, ignored })
  }
  get ignoredPaths() {
    return this.ignored
  }
  toggle(source: MediaSource) {
    if (!sourceNames.includes(source)) throw Error('Unknown media source.')
    const sources = sourceNames.filter((name) => this.prefs.sources.includes(name) !== (name === source))
    this.commit({ ...this.prefs, sources })
  }
  clearHidden() {
    this.commit({ ...this.prefs, hidden: [], ignored: [] })
  }
  hide(id: string) {
    const entry = this.files.get(id)
    if (!entry) return
    this.commit({ ...this.prefs, hidden: [...this.prefs.hidden, entry.stable].slice(-10000) })
  }
  private async scan(token: number) {
    const enabled = new Set(this.prefs.sources)
    if (!this.locations.isScreenshot) enabled.delete('screenshots')
    const hidden = new Set(this.prefs.hidden)
    const blocked = new Set<ComputerSource>()
    const found: Entry[] = []
    const locations = this.locations.folders()
    const folders = new Map<string, ComputerSource[]>()
    for (const source of ['documents', 'desktop', 'downloads', 'screenshots'] as const) {
      if (!enabled.has(source) && !enabled.has('screenshots')) continue
      const path = locations[source]
      if (!path || !isAbsolute(path) || parse(path).root === resolve(path)) continue
      if (hiddenDirectory(this.ignored, path)) continue
      folders.set(path, [...(folders.get(path) ?? []), source])
    }
    const existing = new Map([...this.files.values()].map((file) => [file.path, file]))
    for (const [path, sources] of folders) {
      if (this.generation !== token) return
      try {
        // No recursion, links, packages or hidden entries. A custom screenshot
        // folder only contributes files with the system's screen-capture mark.
        const parent = await lstat(path)
        if (!parent.isDirectory()) continue
        const children = await readdir(path, { withFileTypes: true })
        if (this.generation !== token) return
        this.observe(path)
        const names = children.filter(
          (row) =>
            row.isFile() &&
            !row.name.startsWith('.') &&
            formats.has(extname(row.name).toLowerCase().slice(1)),
        )
        for (let from = 0; from < names.length; from += 16) {
          if (this.generation !== token) return
          await Promise.all(
            names.slice(from, from + 16).map(async ({ name }) => {
              const file = join(path, name)
              if (this.ignored.size && this.ignored.has(hiddenPathKey(file))) return
              const info = await lstat(file).catch(() => undefined)
              if (!info || !safeFile(info) || this.generation !== token) return
              const key = version(info)
              const old = existing.get(file)
              if (old?.version === key) {
                found.push(old)
                return
              }
              const stable = stableIdentity(info)
              if (hidden.has(stable)) return
              const screenshot = this.locations.isScreenshot?.(file)
              const source = screenshot
                ? 'screenshots'
                : sources.find((s) => s !== 'screenshots' && enabled.has(s))
              if (!source || !enabled.has(source)) return
              const mime = formats.get(extname(name).toLowerCase().slice(1))!
              found.push({
                path: file,
                version: key,
                stable,
                mime,
                item: {
                  name,
                  id: randomUUID(),
                  source,
                  movie: mime.startsWith('video/'),
                  created: Math.floor(info.birthtimeMs || info.mtimeMs),
                },
              })
            }),
          )
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
          for (const source of sources) blocked.add(source)
      }
    }
    if (this.generation !== token) return
    found.sort((a, b) => b.item.created - a.item.created || a.item.name.localeCompare(b.item.name))
    const unique = new Map<string, Entry>()
    for (const file of found) unique.set(file.stable, file)
    this.files = new Map([...unique.values()].map((file) => [file.item.id, file]))
    this.blocked = [...blocked]
  }
  async read(refresh = false): Promise<LibraryMedia> {
    if (this.prefs.enabled && (this.dirty || refresh || this.pending)) {
      if (!this.pending) {
        this.dirty = false
        const token = this.generation
        this.pending = this.scan(token).finally(() => {
          if (this.generation === token) this.pending = undefined
        })
      }
      await this.pending
    }
    return {
      enabled: this.prefs.enabled,
      sources: this.prefs.sources.slice(),
      blocked: this.blocked.slice(),
      hidden: this.prefs.hidden.length + this.ignored.size,
      files: [...this.files.values()].map((file) => ({ ...file.item })),
    }
  }
  screenshotPaths() {
    return [...this.files.values()]
      .filter((entry) => entry.item.source === 'screenshots')
      .map((entry) => entry.path)
  }
  current(id: string, path: string) {
    return this.prefs.enabled && this.files.get(id)?.path === path
  }
  async file(id: string) {
    const file = this.files.get(id)
    if (!file || !this.prefs.enabled || basename(file.path) !== file.item.name)
      throw Error('Media no longer available.')
    const handle = await open(
      file.path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    try {
      const info = await handle.stat()
      if (!safeFile(info) || file.version !== version(info)) throw Error('This file has changed.')
      const header = Buffer.alloc(12)
      await handle.read(header, 0, header.length, 0)
      if (!this.current(id, file.path) || !matchesFormat(header, file.mime))
        throw Error('Unsupported media.')
      return { handle, path: file.path, mime: file.mime, size: info.size, signal: this.abort.signal }
    } catch (error) {
      await handle.close()
      throw error
    }
  }
}

export function mediaRange(range: string | null, size: number) {
  if (!Number.isSafeInteger(size) || size <= 0) return
  if (!range) return { start: 0, end: size - 1, status: 200 }
  const match = range.match(/^bytes=(\d*)-(\d*)$/)
  if (!match || (!match[1] && !match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (start > end || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) return
  return { start, end, status: 206 }
}
