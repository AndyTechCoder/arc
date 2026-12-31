import { basename } from 'node:path'
import { crc32 } from 'node:zlib'
import { fromBufferPromise, type Entry, type ZipFile } from 'yauzl'
import type { EaselFormat, NoteImage } from '../../shared/types'
import { readHTMLNote, type AttachPNG } from './noteHTML'
import { noteAttachments } from './noteAttachments'
import { MB, readRegular, regularComponent, label, SwitchError } from './files'

export interface ExportedNote {
  name: string
  title: string
  body: string
  formats?: EaselFormat[]
  images?: NoteImage[]
  omitted?: number
}

export interface NoteExport {
  notes: ExportedNote[]
  skipped: number
}

const suffix = /\.(?:md|markdown|txt|html?)$/i
const limit =
  'Choose up to 1,000 Notes with 16 MB in total. Each file can be up to 2 MB for text, 3 MB for Markdown or 8 MB for HTML.'

// A million UTF-16 code units can occupy three million UTF-8 bytes.
// HTML also represents special characters as entities and embeds PNGs.
function fileLimit(name: string) {
  if (/\.html?$/i.test(name)) return 8 * MB
  if (/\.txt$/i.test(name)) return 2 * MB
  return 3 * MB
}
const damaged = 'This Notes export is incomplete or damaged. Try exporting it again.'
const text = new TextDecoder('utf-8', { fatal: true })

function decode(name: string, data: Buffer, attach?: AttachPNG): ExportedNote | undefined {
  let body: string
  try {
    body = text.decode(data)
  } catch {
    return
  }
  if (body.includes('\0')) return
  const file = name.split('/').at(-1)!
  const fallback = label(file.replace(suffix, ''), 200) || 'Untitled Note'
  if (/\.html?$/i.test(file)) {
    const rich = readHTMLNote(body, fallback, attach)
    return rich && { name, ...rich }
  }
  // Arc Rebuilt writes the title as a single first-level heading above
  // a blank line. Keep ordinary headings and all plain text intact.
  const heading = /\.txt$/i.test(file) ? null : /^# ([^\r\n]{1,200})\r?\n\r?\n/.exec(body)
  const title = heading && label(heading[1], 200)
  if (heading && title) body = body.slice(heading[0].length)
  if (body.length > 1_000_000) throw new SwitchError(limit)
  return { name, title: title || fallback, body }
}

async function contents(archive: ZipFile, entry: Entry) {
  const stream = await archive.openReadStreamPromise(entry)
  const data = Buffer.alloc(entry.uncompressedSize)
  let offset = 0
  for await (const chunk of stream) {
    if (chunk.length > data.length - offset) throw new SwitchError(damaged)
    offset += chunk.copy(data, offset)
  }
  if (offset !== data.length || crc32(data) !== entry.crc32) throw new SwitchError(damaged)
  return data
}

// Run only in the import worker. No archive member becomes a path on
// disk. Attachments, links, rich text and embedded markup stay inert.
export async function readNoteFiles(paths: string[]): Promise<NoteExport> {
  const notes: ExportedNote[] = []
  let skipped = 0
  let files = 0
  let remaining = 16 * MB
  function reserve(name: string, bytes: number) {
    if (
      !Number.isSafeInteger(bytes) ||
      bytes < 0 ||
      bytes > fileLimit(name) ||
      bytes > remaining ||
      ++files > 1000
    )
      throw new SwitchError(limit)
    remaining -= bytes
  }
  function add(note: ExportedNote | undefined) {
    if (note) notes.push(note)
    else skipped++
  }
  if (!paths.length || paths.length > 1000) throw new SwitchError(limit)
  if (paths.some((path) => /\.zip$/i.test(path))) {
    if (paths.length !== 1) throw new SwitchError('Choose one Notes ZIP at a time.')
    const bytes = readRegular(paths[0], 64 * MB)
    if (!bytes) throw new SwitchError(damaged)
    const archive = await fromBufferPromise(bytes, { strictFileNames: true, validateEntrySizes: true })
    try {
      let compressed = bytes.length
      function read(entry: Entry) {
        // Repeated references to the same compressed bytes must not
        // multiply the amount of work beyond the size of the archive.
        if (
          !Number.isSafeInteger(entry.compressedSize) ||
          entry.compressedSize < 0 ||
          entry.compressedSize > compressed
        )
          throw new SwitchError(damaged)
        compressed -= entry.compressedSize
        return contents(archive, entry)
      }
      const attachments = noteAttachments(read)
      const documents: Entry[] = []
      if (archive.entryCount > 4096) throw new SwitchError(limit)
      for await (const entry of archive.eachEntry()) {
        const name = entry.fileName
        if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue
        const parts = name.split('/')
        if (parts.some((part) => part.startsWith('.'))) continue
        const kind = (entry.externalFileAttributes >>> 16) & 0xf000
        const regular =
          name.length <= 1024 &&
          parts.every(regularComponent) &&
          (!kind || kind === 0x8000) &&
          !entry.isEncrypted() &&
          [0, 8].includes(entry.compressionMethod)
        if (!regular || !suffix.test(name)) {
          if (name.length <= 1024 && /\.png$/i.test(name)) attachments.index(entry, regular)
          skipped++
          continue
        }
        reserve(name, entry.uncompressedSize)
        documents.push(entry)
      }
      // A picture may precede or follow its Note in the directory.
      for (const entry of documents) {
        const data = await read(entry)
        add(await attachments.resolve(entry.fileName, (attach) => decode(entry.fileName, data, attach)))
      }
      skipped -= attachments.used.size
    } finally {
      archive.close()
    }
  } else {
    for (const path of paths) {
      const file = basename(path)
      if (!regularComponent(file) || !suffix.test(file))
        throw new SwitchError('Choose HTML, Markdown or plain text Notes.')
      const data = readRegular(path, fileLimit(file))
      if (!data) throw new SwitchError(damaged)
      reserve(file, data.length)
      add(decode(file, data))
    }
  }
  if (!notes.length) throw new SwitchError('No UTF-8 HTML, Markdown or plain text Notes were found.')
  return { notes, skipped }
}
