import { dirname } from 'node:path'
import { BinaryReader, WireType } from '@bufbuild/protobuf/wire'
import { dict, type Dict } from '../../shared/arcFormat'
import { sharedCSS } from '../../shared/boostRules'
import { SourceFolder } from './files'
import { liveValues } from './levelSnapshot'

// Firebase Apple SDK LevelDbRemoteDocumentKey: table 5, ordered path
// segments 62, terminator 0. Match the collection before looking at values.
const prefix = Buffer.from('\x85remote_document\0\x01\xbeboosts\0\x01\xbe', 'latin1')
const suffix = Buffer.from([0, 1, 0x80])
const documentRoot = 'projects/bcny-arc-server/databases/(default)/documents/boosts/'
const decoder = new TextDecoder('utf-8', { fatal: true })

function boostID(key: Buffer) {
  if (
    !key.subarray(0, prefix.length).equals(prefix) ||
    !key.subarray(-suffix.length).equals(suffix) ||
    key.length > prefix.length + 128 + suffix.length
  )
    return
  const id = key.toString('latin1', prefix.length, key.length - suffix.length)
  return /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : undefined
}

// Only parse selected length-delimited fields. No queries, mutations,
// snapshots, user records or author fields leave the cache reader.
function* fields(bytes: Uint8Array) {
  const reader = new BinaryReader(bytes)
  let n = 0
  while (reader.pos < reader.len) {
    if (++n > 512) throw Error()
    const [tag, type] = reader.tag()
    if (type === WireType.LengthDelimited) yield { tag, bytes: reader.bytes() }
    else reader.skip(type, tag, 4)
  }
}
function stringValue(value: Uint8Array) {
  for (const field of fields(value)) {
    if (field.tag === 17) return decoder.decode(field.bytes)
  }
  return undefined
}
function design(id: string, bytes: Uint8Array) {
  // firestore.client.MaybeDocument.document = 2. A no_document or
  // unknown_document supersedes an earlier design without reviving it.
  let doc: Uint8Array | undefined
  for (const f of fields(bytes)) {
    if (f.tag === 1 || f.tag === 3) return
    if (f.tag === 2) doc = f.bytes
  }
  if (!doc) return
  const map: Uint8Array[] = []
  let name = ''
  for (const field of fields(doc)) {
    if (field.tag === 1) name = decoder.decode(field.bytes)
    if (field.tag === 2) map.push(field.bytes)
  }
  if (name !== documentRoot + id) throw Error()
  const strings = new Map<string, string>()
  for (const entry of map) {
    let key = ''
    let value: Uint8Array | undefined
    for (const field of fields(entry)) {
      if (field.tag === 1) key = decoder.decode(field.bytes)
      if (field.tag === 2) value = field.bytes
    }
    if (!value || !['data', 'hostPattern', 'title'].includes(key)) continue
    const text = stringValue(value)
    if (text !== undefined) strings.set(key, text)
  }
  const raw = strings.get('data')
  const hostPattern = strings.get('hostPattern')
  if (!raw || !hostPattern) throw Error()
  // Keep the site association on the document itself authoritative.
  const data = dict(JSON.parse(raw))
  if (Object.hasOwn(data, '_0')) throw Error()
  // An old visual payload may repeat a stale site. Keep the document's
  // association for styling, but don't offer any code with conflicting hosts.
  if (
    ['hostPattern', 'host', 'domain'].some(
      (key) => Object.hasOwn(data, key) && data[key] !== hostPattern,
    )
  ) {
    if (data.js || data.javascript) data.hasJS = true
    delete data.js
    delete data.javascript
    if (data.css && sharedCSS(data.css) === undefined) {
      data.omittedStyles = true
      delete data.css
    }
  }
  return { ...data, hostPattern, title: strings.get('title') }
}

export function boostCache(files: SourceFolder, standard: string) {
  const parts = ['firestore', 'Arc', 'bcny-arc-server', 'main']
  // A selected backup must be self-contained. Never mix it with the
  // current Mac's preferences or the cache beside another installation.
  const path = files.isStandard(standard)
    ? new SourceFolder(dirname(standard)).path(parts, 'dir')
    : (files.path(parts, 'dir') ?? (files.path(['Boosts', 'CURRENT']) && files.path(['Boosts'], 'dir')))
  if (!path) return
  const rows = new Map<string, Dict>()
  let missed = 0
  for (const { id, value } of liveValues(new SourceFolder(path), boostID)) {
    try {
      const row = design(id, value)
      if (row) rows.set(id, row)
    } catch {
      missed++
    }
  }
  if (missed) files.problem(missed + ' cached Boost records could not be read.')
  return rows
}
