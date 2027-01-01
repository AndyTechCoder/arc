// Read the live files of a stopped Arc data store. Opening the directory with
// LevelDB would acquire LOCK, replay writes and possibly compact the source.
// See google/leveldb doc/{log,table}_format.md and db/version_edit.cc.
import { lstatSync, readdirSync, type Stats } from 'node:fs'
import { uncompress } from 'snappyjs'
import { MB, sameFile, SourceFolder, SwitchError } from './files'

function requireValid(value: unknown): asserts value {
  if (!value)
    throw new SwitchError('The local database is incomplete or changed. Quit Arc and try again.')
}

class Cursor {
  offset = 0
  constructor(readonly bytes: Buffer) {}
  get left() {
    return this.bytes.length - this.offset
  }
  take(size: number) {
    requireValid(size >= 0 && size <= this.left)
    this.offset += size
    return this.bytes.subarray(this.offset - size, this.offset)
  }
  number() {
    let n = 0
    for (let shift = 0; shift <= 49; shift += 7) {
      requireValid(this.left)
      const b = this.bytes[this.offset++]
      n += (b & 127) * 2 ** shift
      if (b < 128) {
        requireValid(Number.isSafeInteger(n))
        return n
      }
    }
    throw new SwitchError('Unsupported database format.')
  }
  slice() {
    return this.take(this.number())
  }
}

// LevelDB uses the Castagnoli polynomial and masks the stored checksum.
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0x82f63b78 : 0)
  return i
})
function checksum(bytes: Buffer) {
  let crc = -1
  for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8)
  crc = ~crc
  return (((crc >>> 15) | (crc << 17)) + 0xa282ead8) >>> 0
}

function* logRecords(file: Buffer) {
  const block = 32768
  let parts: Buffer[] = []
  let length = 0
  for (let pos = 0; pos < file.length;) {
    const end = Math.min(file.length, pos + block - (pos % block))
    if (end - pos < 7) {
      requireValid(!file.subarray(pos, end).some(Boolean))
      pos = end
      continue
    }
    const size = file.readUInt16LE(pos + 4)
    const type = file[pos + 6]
    const next = pos + 7 + size
    if (!type && !size && !file.subarray(pos, end).some(Boolean)) {
      pos = end
      continue
    }
    requireValid(type >= 1 && type <= 4 && next <= end)
    requireValid(checksum(file.subarray(pos + 6, next)) === file.readUInt32LE(pos))
    requireValid(type <= 2 === (parts.length === 0))
    length += size
    requireValid(length <= 16 * MB && parts.length < 1024)
    parts.push(file.subarray(pos + 7, next))
    if (type === 1 || type === 4) {
      yield new Cursor(parts.length === 1 ? parts[0] : Buffer.concat(parts, length))
      parts = []
      length = 0
    }
    pos = next
  }
  requireValid(!parts.length)
}

function manifest(file: Buffer) {
  const tables = new Map<number, number>()
  let log: number | undefined,
    previous = 0
  for (const c of logRecords(file)) {
    while (c.left) {
      const field = c.number()
      if (field === 1) requireValid(c.slice().toString() === 'leveldb.BytewiseComparator')
      else if (field === 2) log = c.number()
      else if (field === 3 || field === 4) c.number()
      else if (field === 5) {
        c.number()
        c.slice()
      } else if (field === 6) {
        c.number()
        tables.delete(c.number())
      } else if (field === 7) {
        c.number() // level
        tables.set(c.number(), c.number())
        requireValid(tables.size <= 1024)
        c.slice() // first and last internal keys
        c.slice()
      } else if (field === 9) previous = c.number()
      else throw new SwitchError('Unsupported database manifest.')
    }
  }
  requireValid(log !== undefined)
  return { tables, log, previous }
}

type Accept = (key: Buffer, sequence: bigint, value?: Buffer) => void
function writes(file: Buffer, accept: Accept) {
  for (const c of logRecords(file)) {
    let sequence = c.take(8).readBigUInt64LE()
    const count = c.take(4).readUInt32LE()
    requireValid(count <= 1_000_000)
    for (let i = 0; i < count; i++) {
      const type = c.take(1)[0]
      requireValid(type === 1 || type === 0)
      const key = c.slice()
      accept(key, sequence++, type === 1 ? c.slice() : undefined)
    }
    requireValid(!c.left)
  }
}

// Decode prefix-compressed keys, checking each advertised restart point.
type ReadBudget = { left: number; keyBytes: number }
function* entries(block: Buffer, budget: ReadBudget) {
  requireValid(block.length >= 8)
  const count = block.readUInt32LE(block.length - 4)
  const end = block.length - 4 - 4 * count
  requireValid(count > 0 && end >= 0 && block.readUInt32LE(end) === 0)
  const c = new Cursor(block.subarray(0, end))
  let key: Buffer = Buffer.alloc(0)
  let restart = 0
  while (c.left) {
    const start = c.offset
    const shared = c.number(),
      extra = c.number(),
      size = c.number()
    // Account for expanded keys too. A long common prefix can occur
    // thousands of times in a small block.
    budget.keyBytes -= shared + extra
    requireValid(budget.keyBytes >= 0 && shared <= key.length && shared + extra <= 65536)
    if (restart < count && start === block.readUInt32LE(end + 4 * restart)) {
      requireValid(!shared)
      restart++
    }
    const suffix = c.take(extra)
    key = shared ? Buffer.concat([key.subarray(0, shared), suffix]) : suffix
    yield { key, value: c.take(size) }
  }
  requireValid(restart === count || (!end && count === 1))
}

function table(file: Buffer, accept: Accept, budget: ReadBudget) {
  const footer = file.length - 48
  requireValid(footer >= 0 && file.subarray(-8).toString('hex') === '57fb808b247547db')
  const handles = new Cursor(file.subarray(footer, footer + 40))
  handles.number() // metaindex, unused
  handles.number()
  let previousEnd = 0
  function read(c: Cursor, limit: number) {
    const offset = c.number(),
      size = c.number()
    const end = offset + size
    requireValid(offset >= previousEnd && end + 5 <= limit)
    previousEnd = end + 5
    requireValid(checksum(file.subarray(offset, end + 1)) === file.readUInt32LE(end + 1))
    const type = file[end]
    requireValid(type === 0 || type === 1)
    const raw = file.subarray(offset, end)
    const block = type ? uncompress(raw, Math.min(8 * MB, budget.left)) : raw
    budget.left -= block.length
    requireValid(budget.left >= 0)
    return { block, offset }
  }
  const index = read(handles, footer)
  previousEnd = 0
  for (const row of entries(index.block, budget)) {
    const c = new Cursor(row.value)
    const { block } = read(c, index.offset)
    requireValid(!c.left)
    for (const { key, value } of entries(block, budget)) {
      requireValid(key.length >= 8)
      const tag = key.readBigUInt64LE(key.length - 8)
      const type = Number(tag & 255n)
      requireValid(type <= 1)
      accept(key.subarray(0, -8), tag >> 8n, type ? value : undefined)
    }
  }
}

// Keep only the newest version of matching keys. A later tombstone wins
// over every old value, regardless of which table the manifest lists first.
export function liveValues(
  folder: SourceFolder,
  identify: (key: Buffer) => string | undefined,
  maxKeys = 5000,
  maxBytes = 128 * MB,
) {
  const stamps = new Map<string, Stats>([[folder.root, lstatSync(folder.root)]])
  let remaining = maxBytes
  const read = (file: string, limit = 64 * MB) => {
    const path = folder.path([file])
    requireValid(path)
    stamps.set(path, lstatSync(path))
    const bytes = folder.bytes([file], Math.min(remaining, limit))
    requireValid(bytes)
    remaining -= bytes.length
    return bytes
  }
  const current = read('CURRENT', 256).toString('utf8')
  requireValid(/^MANIFEST-[0-9]{6,16}\n$/.test(current))
  const { tables, log, previous } = manifest(read(current.trim(), 8 * MB))
  const names = new Set(readdirSync(folder.root))
  const active = new Map<string, { sequence: bigint; value?: Buffer }>()
  let retained = 0,
    retainedKeys = 0,
    events = 0
  const accept: Accept = (key, sequence, value) => {
    requireValid(++events <= 1_000_000 && sequence < 1n << 56n)
    const id = identify(key)
    if (!id) return
    const seen = active.get(id)
    if (seen && seen.sequence >= sequence) {
      if (seen.sequence === sequence)
        requireValid(seen.value ? value && seen.value.equals(value) : !value)
      return
    }
    // A deletion still retains its key until all older tables have been
    // checked. Bound that memory separately from the live value budget.
    if (!seen) {
      retainedKeys += Buffer.byteLength(id)
      requireValid(retainedKeys <= 24 * MB)
    }
    retained += (value?.length ?? 0) - (seen?.value?.length ?? 0)
    requireValid(retained <= 24 * MB && (!value || value.length <= 2 * MB))
    // Detach from the rest of the table or log as soon as possible.
    active.set(id, { sequence, value: value && Buffer.from(value) })
    requireValid(active.size <= maxKeys)
  }
  const budget = { left: maxBytes * 1.5, keyBytes: maxBytes }
  for (const [id, size] of tables) {
    const prefix = String(id).padStart(6, '0')
    const bytes = read(names.has(prefix + '.ldb') ? prefix + '.ldb' : prefix + '.sst')
    requireValid(bytes.length === size)
    table(bytes, accept, budget)
  }
  // LevelDB recovery also replays newer logs after a manifest rollover.
  const logs = [...names].filter((name) => {
    if (!/^[0-9]{6,16}\.log$/.test(name)) return false
    const n = Number(name.slice(0, -4))
    return n === previous || n >= log
  })
  requireValid(logs.length <= 128)
  for (const id of [log, previous])
    requireValid(!id || logs.includes(String(id).padStart(6, '0') + '.log'))
  for (const name of logs) writes(read(name), accept)
  for (const [path, stamp] of stamps) requireValid(sameFile(stamp, lstatSync(path)))
  return [...active].flatMap(([id, entry]) => (entry.value ? [{ id, value: entry.value }] : []))
}
