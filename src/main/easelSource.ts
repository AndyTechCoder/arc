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
  pictureBundle,
  bundledPictures,
  type EaselInput,
  type LooseBoard,
} from '../shared/easelArchive'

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
      throw new EaselSelectionError('Choose a smaller collection of Easels.')
    // Reserve the entire size before reading so a changed file cannot
    // cause a collection to exceed its budget.
    this.remaining -= stat.size
    return regular(path, stat.size, selected)
  }

  // Export as Image contains one rendered picture. Only a file chosen
  // explicitly in Finder qualifies, never an asset in a ZIP or folder.
  async picture(path: string) {
    const bytes = await this.read(path, MAX_IMAGE, true)
    if (!bytes) throw new EaselSelectionError('Choose a regular PNG or JPEG up to 20 MB.')
    const signature = Buffer.from(bytes.subarray(0, 8)).toString('hex')
    const png = signature === '89504e470d0a1a0a'
    if (!png && !signature.startsWith('ffd8ff'))
      throw new EaselSelectionError(
        'One of these images isn’t a PNG or JPEG. Check the original export.',
      )
    const title = basename(path).replace(/\.(?:png|jpe?g)$/i, '') || 'Untitled Easel'
    const src = png ? 'images/easel.png' : 'images/easel.jpg'
    // The sandbox determines oriented dimensions before publication.
    const data = new TextEncoder().encode(
      JSON.stringify({
        title,
        titleFrame: null,
        objects: [
          {
            frame: { x: 0.05, y: 0.05, width: 0.9, height: 0.9 },
            content: { type: 'image', src, altText: title },
          },
        ],
      }),
    )
    this.boards.push({ name: title, data, imageOnly: true, images: [[src, bytes]] })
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
        bundle = pictureBundle(source)
        data = copy
        recovered = true
      }
    }
    if (!data) return false
    this.json += data.byteLength
    if (this.boards.length >= MAX_BOARDS || this.json > MAX_COLLECTION_JSON)
      throw new EaselSelectionError('Choose a smaller collection of Easels.')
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

async function readGallery(collection: Collection, path: string) {
  const names: string[] = []
  let scanned = 0
  for await (const entry of await opendir(path)) {
    if (++scanned > 4096) throw Error('Choose the folder containing your exported Easels.')
    if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== '__MACOSX')
      names.push(entry.name)
    if (names.length > MAX_FILES) throw new EaselSelectionError('Choose a smaller collection of Easels.')
  }
  collection.matchGallery(names)
  for (const board of names.sort((a, b) => a.localeCompare(b))) {
    const dir = join(path, board)
    if (await folder(dir)) await collection.board(dir)
  }
}

async function selectedPath(selected: string) {
  return join(await realpath(dirname(selected)), basename(selected))
}

// Safe to show during setup. File system errors can include the source path.
export class EaselSelectionError extends Error {}

const collectionOnly =
  'Choose a ZIP or collection on its own. You can select several individual Easels together.'

// Finder can return boards from unrelated exports in one selection. Read
// them in picker order with a shared budget, but a separate picture root
// per board. Only a sole selection can initiate a collection scan.
export async function readEaselSource(selected: string[]): Promise<EaselInput> {
  if (!selected.length) throw new EaselSelectionError(collectionOnly)
  if (selected.length > MAX_BOARDS)
    throw new EaselSelectionError('Choose a smaller collection of Easels.')
  const collection = new Collection()
  const name = basename(selected[0])
  let skipped = 0
  for (const file of selected) {
    const path = await selectedPath(file)
    if (await folder(path)) {
      if (await collection.board(path, undefined, selected.length === 1)) continue
      if (selected.length > 1) throw new EaselSelectionError(collectionOnly)
      await readGallery(collection, path)
    } else if (/\.zip$/i.test(path)) {
      if (selected.length > 1) throw new EaselSelectionError(collectionOnly)
      return { name, zip: true, data: await regular(path, MAX_ARCHIVE, true) }
    } else if (/\.(?:png|jpe?g)$/i.test(path)) {
      await collection.picture(path)
    } else if (/\.(?:json|html?)$/i.test(path)) {
      if (!(await collection.board(dirname(path), path))) skipped++
    } else {
      throw Error('Choose an Arc Easels export or an individual board.')
    }
  }
  if (!collection.boards.length)
    throw new EaselSelectionError(
      'No readable Easels were found. Choose an Easels export or an individual board.',
    )
  return { name, boards: collection.boards, skipped }
}
