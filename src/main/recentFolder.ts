import { createHash, randomUUID } from 'node:crypto'
import { watch, type FSWatcher, type Stats } from 'node:fs'
import { lstat, readdir } from 'node:fs/promises'
import { isAbsolute, join, parse, resolve } from 'node:path'
import { hiddenDirectory, hiddenPathKey } from './hiddenMedia'
import type { FolderItem } from '../shared/downloads'

const day = 24 * 60 * 60 * 1000
const none: ReadonlySet<string> = new Set()
type Entry = { file: FolderItem; path: string; signature: string; identity: string; executable: boolean }

export function folderIdentity(stat: Stats) {
  return createHash('sha256').update([stat.dev, stat.ino, stat.birthtimeMs].join('/')).digest('hex')
}
function signature(stat: Stats) {
  return [stat.dev, stat.ino, stat.birthtimeMs, stat.ctimeMs, stat.mtimeMs, stat.size].join('/')
}
function eligible(stat: Stats) {
  return stat.isDirectory() || (stat.isFile() && stat.nlink === 1)
}

// Only open common document and media types through the system association.
// Packages, programs and unknown types can still be revealed in the file manager.
export function canOpenRecent(entry: Pick<Entry, 'file' | 'executable'>) {
  if (entry.file.directory) return !entry.file.name.includes('.')
  return (
    !entry.executable &&
    /\.(?:txt|pdf|md|rtf|csv|png|jpe?g|heic|heif|webp|avif|gif|bmp|tiff?|mov|mp4|webm|m4a|aac|flac|mp3|wav)$/i.test(
      entry.file.name,
    )
  )
}

// A column owns only the visible slice of the system Downloads directory.
// Use a fresh reference when an item is replaced, even at the same path.
export class RecentFolder {
  private entries = new Map<string, Entry>()
  private watcher?: FSWatcher
  private debounce?: NodeJS.Timeout
  private generation = 0
  private rootIdentity = ''
  constructor(
    readonly root: string,
    private changed: () => void,
    private ignored: () => ReadonlySet<string> = () => none,
  ) {}
  close() {
    this.generation++
    this.watcher?.close()
    this.watcher = undefined
    clearTimeout(this.debounce)
    this.entries.clear()
    this.rootIdentity = ''
  }
  hide(hidden: Set<string>) {
    // Invalidate pending scans and the dismissed file without changing
    // the references or thumbnails for its still-visible siblings.
    this.generation++
    for (const [id, entry] of this.entries) if (hidden.has(entry.identity)) this.entries.delete(id)
  }
  private observe() {
    if (this.watcher) return
    try {
      const watcher = watch(this.root, { persistent: false }, () => {
        clearTimeout(this.debounce)
        this.debounce = setTimeout(this.changed, 140)
        this.debounce.unref()
      })
      this.watcher = watcher
      watcher.on('error', () => {
        watcher.close()
        if (this.watcher === watcher) this.watcher = undefined
      })
    } catch {
      // Every new hover also refreshes the directory.
    }
  }
  private async directory() {
    if (!isAbsolute(this.root) || resolve(this.root) === parse(this.root).root)
      throw Error('Unavailable Downloads folder.')
    const root = await lstat(this.root)
    if (!root.isDirectory()) throw Error('Unavailable Downloads folder.')
    return folderIdentity(root)
  }
  async list(known: Set<string>, hidden: Set<string>, now = Date.now()) {
    const paths = this.ignored()
    if (hiddenDirectory(paths, this.root)) {
      this.close()
      return []
    }
    const version = ++this.generation
    const root = await this.directory()
    if (version !== this.generation) return []
    this.observe()
    const names = (await readdir(this.root, { withFileTypes: true })).filter(
      (entry) =>
        (entry.isDirectory() || entry.isFile()) &&
        !entry.name.startsWith('.') &&
        !/\.crdownload$/i.test(entry.name) &&
        !known.has(join(this.root, entry.name)) &&
        (!paths.size || !paths.has(hiddenPathKey(join(this.root, entry.name), entry.isDirectory()))),
    )
    const prior = new Map([...this.entries.values()].map((entry) => [entry.path, entry]))
    const found: Entry[] = []
    for (let start = 0; start < names.length; start += 32) {
      if (version !== this.generation) return []
      await Promise.all(
        names.slice(start, start + 32).map(async ({ name }) => {
          const path = join(this.root, name)
          const stat = await lstat(path).catch(() => undefined)
          if (!stat || !eligible(stat) || stat.mtimeMs < now - day || stat.mtimeMs > now + 1000) return
          const identity = folderIdentity(stat)
          if (hidden.has(identity)) return
          const label = signature(stat)
          const old = prior.get(path)
          const id = old?.signature === label ? old.file.id : randomUUID()
          found.push({
            file: { id, directory: stat.isDirectory(), name, modified: stat.mtimeMs },
            path,
            identity,
            signature: label,
            executable: !!(stat.mode & 0o111),
          })
        }),
      )
    }
    if (root !== (await this.directory())) throw Error('Downloads folder changed.')
    if (version !== this.generation || this.ignored() !== paths) return []
    found.sort((a, b) => b.file.modified - a.file.modified || a.file.name.localeCompare(b.file.name))
    this.rootIdentity = root
    this.entries = new Map(found.slice(0, 6).map((entry) => [entry.file.id, entry]))
    return [...this.entries.values()].map((entry) => ({ ...entry.file }))
  }
  async item(id: string) {
    const entry = this.entries.get(id)
    const paths = this.ignored()
    if (
      entry &&
      !hiddenDirectory(paths, this.root) &&
      (!paths.size || !paths.has(hiddenPathKey(entry.path, entry.file.directory))) &&
      this.rootIdentity === (await this.directory())
    ) {
      const stat = await lstat(entry.path).catch(() => undefined)
      if (
        stat &&
        eligible(stat) &&
        signature(stat) === entry.signature &&
        this.ignored() === paths &&
        this.entries.get(id) === entry
      )
        return entry
    }
    throw Error('This item is no longer in Recent Downloads.')
  }
}
