import { galleryMetadata, siblingLookup, type BoardMetadata } from '../shared/easelGallery'
import { lstat, open, opendir, realpath } from 'node:fs/promises'
import { constants } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import {
  MAX_ARCHIVE,
  MAX_BOARDS,
  MAX_COLLECTION_JSON,
  MAX_FILES,
  MAX_IMAGE,
  MAX_JSON,
  MAX_VIEWER,
  embeddedEasel,
  imagePath,
  namedPictures,
  readableEasel,
  viewerData,
  type EaselInput,
  type LooseBoard,
} from '../shared/easelArchive'

// Single-page exports contain a separate, inert map of the local PNGs.
// Only decode images the validated document actually uses. A standalone
// export must never resolve a missing image against a neighboring folder.
function bundledPictures(body: string, names: Set<string>) {
  const selected: [string, Uint8Array][] = []
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    return selected
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return selected
  if (names.size >= MAX_FILES) throw Error('Too many pictures in this Easel.')
  const members: string[] = []
  let count = 0
  for (const key in raw) {
    if (!Object.hasOwn(raw, key)) continue
    if (++count > MAX_FILES) throw Error('Too many pictures in this Easel.')
    if (imagePath(key) === key) members.push(key)
  }
  const lookup = siblingLookup(members)
  for (const name of names) {
    const key = lookup(name)
    if (!key) continue
    const encoded = (raw as Record<string, unknown>)[key]
    if (
      typeof encoded !== 'string' ||
      encoded.length > 4 * Math.ceil(MAX_IMAGE / 3) ||
      !encoded.startsWith('iVBORw0KGgo') ||
      !/^[a-zA-Z0-9+/]+=*$/.test(encoded)
    )
      continue
    const bytes = Buffer.from(encoded, 'base64')
    if (
      bytes.byteLength <= MAX_IMAGE &&
      bytes.byteLength >= 8 &&
      bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    )
      selected.push([name, new Uint8Array(bytes)])
  }
  return selected
}

// The chosen root can live under a macOS alias such as /var. Resolve its
// ancestors once. Never follow links within it or read a file that was
// replaced between discovery and the read.
async function regular(path: string, max: number, selected = false) {
  const prior = await lstat(path)
  if (
    !prior.isFile() ||
    (!selected && prior.nlink !== 1) ||
    prior.size > max ||
    (await realpath(path)) !== path
  )
    throw Error('Choose a regular file within the Easel export.')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (
      !stat.isFile() ||
      stat.dev !== prior.dev ||
      stat.ino !== prior.ino ||
      stat.size !== prior.size ||
      (!selected && stat.nlink !== 1)
    )
      throw Error('The Easel changed during import.')
    const bytes = new Uint8Array(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
      if (!bytesRead) throw Error('The file changed during import.')
      offset += bytesRead
    }
    const after = await file.stat()
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs)
      throw Error('The Easel changed during import.')
    return bytes
  } finally {
    await file.close()
  }
}

async function folder(path: string) {
  return (
    (await lstat(path).catch(() => undefined))?.isDirectory() &&
    (await realpath(path).catch(() => undefined)) === path
  )
}

class Collection {
  private remaining = MAX_ARCHIVE
  private count = 0
  private json = 0
  readonly boards: LooseBoard[] = []
  private labels = new Map<string, BoardMetadata>()

  matchGallery(names: string[]) {
    const match = siblingLookup(names)
    const resolved = new Map<string, BoardMetadata>()
    for (const [name, value] of this.labels) {
      const key = match(name)
      if (key) resolved.set(key, value)
    }
    this.labels = resolved
  }

  private async read(path: string, max: number, selected = false) {
    const stat = await lstat(path).catch(() => undefined)
    if (!stat?.isFile() || (!selected && stat.nlink !== 1)) return
    if (stat.size > max) {
      if (max === MAX_IMAGE) return
      throw Error('Choose an Easel JSON file smaller than 8 MB.')
    }
    if (++this.count > MAX_FILES || stat.size > this.remaining)
      throw Error('Choose a smaller collection of Easels.')
    // Reserve the entire size before reading so a changed file cannot
    // cause a collection to exceed its budget.
    this.remaining -= stat.size
    return regular(path, stat.size, selected)
  }

  async board(dir: string, selection?: string, collectionRoot = false) {
    const html = selection && /\.html?$/i.test(selection)
    let data = html
      ? undefined
      : await this.read(selection ?? join(dir, 'easel.json'), MAX_JSON, !!selection)
    let recovered = false
    let bundle: string | undefined
    if ((!selection || html) && !readableEasel(data)) {
      const page = await this.read(
        selection ?? join(dir, 'index.html'),
        selection ? MAX_ARCHIVE : MAX_VIEWER,
        !!selection,
      )
      const source = page && new TextDecoder().decode(page)
      const copy = source && embeddedEasel(source)
      if (collectionRoot && source && !copy) this.labels = galleryMetadata(source)
      if (copy && source) {
        bundle = viewerData(source, 'easel-pictures')
        data = copy
        recovered = true
      }
    }
    if (!data) return false
    this.json += data.byteLength
    if (this.boards.length >= MAX_BOARDS || this.json > MAX_COLLECTION_JSON)
      throw Error('Choose a smaller collection of Easels.')
    const name =
      selection && !/^(?:index\.html?|easel\.json)$/i.test(basename(selection))
        ? basename(selection)
        : basename(dir)
    const board: LooseBoard = { name, data, recovered, metadata: this.labels.get(name) }
    this.boards.push(board)
    let raw: unknown
    try {
      raw = JSON.parse(new TextDecoder().decode(data))
    } catch {
      // Keep invalid manifests in the count of skipped boards.
      return true
    }
    const pictures = namedPictures(raw)
    if (bundle !== undefined) {
      board.images = bundledPictures(bundle, pictures)
      return true
    }
    if (!pictures.size || !(await folder(join(dir, 'images')))) return true
    // Resolve against actual children only. A case-insensitive volume
    // must not select an arbitrary file when multiple ZIP names collide.
    const available: string[] = []
    let scanned = 0
    for await (const entry of await opendir(join(dir, 'images'))) {
      if (++scanned > MAX_FILES * 2) throw Error('Too many pictures in this Easel.')
      const key = 'images/' + entry.name
      if (imagePath(key) === key) available.push(key)
    }
    const lookup = siblingLookup(available)
    board.images = []
    for (const key of pictures) {
      const actual = lookup(key)
      if (!actual) continue
      const image = await this.read(join(dir, actual), MAX_IMAGE)
      if (image) board.images.push([key, image])
    }
    return true
  }
}

export async function readEaselSource(selected: string): Promise<EaselInput> {
  const path = join(await realpath(dirname(selected)), basename(selected))
  const name = basename(path)
  const collection = new Collection()
  if (await folder(path)) {
    // The exported layout is <collection>/<board>/easel.json. A selected
    // board folder stands alone. No recursive search or viewer execution.
    if (!(await collection.board(path, undefined, true))) {
      const names: string[] = []
      let scanned = 0
      for await (const entry of await opendir(path)) {
        if (++scanned > 4096) throw Error('Choose the folder containing your exported Easels.')
        if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== '__MACOSX')
          names.push(entry.name)
        if (names.length > MAX_FILES) throw Error('Choose a smaller collection of Easels.')
      }
      collection.matchGallery(names)
      for (const board of names.sort((a, b) => a.localeCompare(b))) {
        const dir = join(path, board)
        if (await folder(dir)) await collection.board(dir)
      }
    }
  } else if (/\.zip$/i.test(name)) {
    return { name, zip: true, data: await regular(path, MAX_ARCHIVE, true) }
  } else if (/\.(?:json|html?)$/i.test(name)) {
    await collection.board(dirname(path), path)
  } else {
    throw Error('Choose an Arc Easels export or an individual board.')
  }
  if (!collection.boards.length)
    throw Error('No readable Easels were found. Choose an Easels export or an individual board.')
  return { name, boards: collection.boards }
}
