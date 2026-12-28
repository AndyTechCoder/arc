import { BinaryReader, WireType } from '@bufbuild/protobuf/wire'
import { articleLimit, articleTitle, articleURL, type SavedArticle } from '../../shared/readingList'
import { MB, SourceFolder, SwitchError } from './files'
import { liveValues } from './levelSnapshot'

// Chromium's BlockingDataTypeStore puts local and account records in
// different key spaces within the same Profile. Filter before retaining
// values. Keep their tombstones separate until the live records are known.
const prefixes = ['reading_list-dt-', 'A-reading_list-dt-'].map((s) => Buffer.from(s))
const decoder = new TextDecoder('utf-8', { fatal: true })
function articleKey(key: Buffer) {
  const prefix = prefixes.find((p) => key.subarray(0, p.length).equals(p))
  if (!prefix) return
  if (key.length > prefix.length + 8192) throw new SwitchError('A Reading List key is too long.')
  return decoder.decode(key)
}

type SourceEntry = {
  url: string
  title: string
  created: bigint
  updated: bigint
  titleUpdated: bigint
  firstRead: bigint
  status: number
  seconds: number
}

// components/reading_list/core/proto/reading_list.proto, ReadingListLocal.
// Ignore offline paths, cached page addresses and retry metadata entirely.
function decode(key: string, value: Uint8Array, now: bigint): SourceEntry {
  const reader = new BinaryReader(value)
  const fields = new Set<number>()
  let id: string | undefined,
    url = '',
    title = ''
  let created = now,
    updated: bigint | undefined,
    titleUpdated = 0n,
    firstRead = 0n
  let status = 2,
    seconds = 0
  let remaining = 128
  while (reader.pos < reader.len) {
    if (!remaining--) throw Error()
    const [tag, type] = reader.tag()
    if (![1, 2, 3, 4, 5, 6, 11, 12, 17].includes(tag)) {
      reader.skip(type, tag, 4)
      continue
    }
    if (fields.has(tag)) throw Error()
    fields.add(tag)
    if (tag <= 3) {
      if (type !== WireType.LengthDelimited) throw Error()
      const raw = reader.bytes()
      if (raw.length > 32768) throw Error()
      const text = decoder.decode(raw)
      if (tag === 1) id = text
      if (tag === 2) title = articleTitle(text)
      if (tag === 3) url = text
    } else {
      if (type !== WireType.Varint) throw Error()
      const n = BigInt(reader.int64())
      if (n < 0n || n > 8640000000000000000n) throw Error()
      if (tag === 4) created = n
      if (tag === 5) updated = n
      if (tag === 6) status = Number(n)
      if (tag === 11) firstRead = n
      if (tag === 12) titleUpdated = n
      if (tag === 17) seconds = Number(n)
    }
  }
  if ((id !== undefined && id !== url) || key !== url || status > 2 || seconds > 0x7fffffff)
    throw Error()
  return {
    url: articleURL(url),
    title,
    created,
    updated: updated ?? created,
    titleUpdated: titleUpdated || created,
    firstRead,
    status,
    seconds,
  }
}

// Match ReadingListEntry::MergeWithEntry. A newer title does not
// necessarily belong to the copy carrying the latest read state.
function merge(a: SourceEntry, b: SourceEntry) {
  if (
    a.titleUpdated < b.titleUpdated ||
    (a.titleUpdated === b.titleUpdated && Buffer.compare(Buffer.from(a.title), Buffer.from(b.title)) < 0)
  ) {
    a.title = b.title
    a.titleUpdated = b.titleUpdated
  }
  if (a.created < b.created) {
    a.created = b.created
    a.firstRead = b.firstRead
    if (b.seconds) a.seconds = b.seconds
  } else if (a.created === b.created && (!a.firstRead || (b.firstRead && b.firstRead < a.firstRead)))
    a.firstRead = b.firstRead
  if (a.updated < b.updated || (a.updated === b.updated && (a.status === 2 || b.status === 1))) {
    a.updated = b.updated
    a.status = b.status
  }
}
function article(entry: SourceEntry): SavedArticle {
  const millis = (value: bigint) => Number(value / 1000n)
  return {
    url: entry.url,
    title: entry.title,
    hasBeenRead: entry.status === 1,
    seen: entry.status !== 2,
    creationTime: millis(entry.created),
    lastUpdateTime: millis(entry.updated),
    firstReadTime: millis(entry.firstRead),
    titleUpdateTime: millis(entry.titleUpdated),
    estimatedReadSeconds: entry.seconds,
  }
}

export function readingLists(files: SourceFolder) {
  let remaining = articleLimit,
    bytes = 48 * MB
  return (directory: string) =>
    files.optional(directory + ' · Reading List', () => {
      const path = files.path(['User Data', directory, 'Sync Data', 'LevelDB'], 'dir')
      if (!path) return
      const folder = new SourceFolder(path)
      if (!folder.path(['CURRENT'])) return
      const now = BigInt(Date.now()) * 1000n
      const entries = new Map<string, SourceEntry>()
      let skipped = 0,
        size = 0
      for (const { id, value } of liveValues(folder, articleKey, articleLimit * 2)) {
        try {
          const entry = decode(id.slice(id.indexOf('-dt-') + 4), value, now)
          const prior = entries.get(entry.url)
          if (prior) merge(prior, entry)
          else entries.set(entry.url, entry)
          size += value.length
        } catch {
          skipped++
        }
      }
      if (entries.size > remaining || size > bytes)
        throw new SwitchError('These reading lists exceed the size limit.')
      remaining -= entries.size
      bytes -= size
      if (skipped) files.problem(directory + ' · Unsupported Reading List entries skipped · ' + skipped)
      return Array.from(entries.values(), article)
    }) ?? []
}
