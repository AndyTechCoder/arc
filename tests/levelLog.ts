// Synthetic LevelDB records for stopped, offline browser data fixtures.
import { BinaryWriter } from '@bufbuild/protobuf/wire'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const u32 = (n: number) => {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32LE(n)
  return bytes
}
const u64 = (n: number) => {
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64LE(BigInt(n))
  return bytes
}
const put = (value: number) => Buffer.from(new BinaryWriter().uint32(value).finish())
const blob = (data: Uint8Array) => Buffer.concat([put(data.length), data])
function crc(data: Buffer) {
  let n = -1
  for (const byte of data) {
    n ^= byte
    for (let i = 0; i < 8; i++) n = (n >>> 1) ^ (n & 1 ? 0x82f63b78 : 0)
  }
  return u32((((~n << 17) | (~n >>> 15)) + 0xa282ead8) >>> 0)
}
function log(record: Buffer) {
  const blocks: Buffer[] = []
  for (let offset = 0; offset < record.length; offset += 32761) {
    const slice = record.subarray(offset, offset + 32761)
    const last = offset + slice.length === record.length
    const type = offset ? (last ? 4 : 3) : last ? 1 : 2
    const part = Buffer.concat([Buffer.of(type), slice])
    blocks.push(crc(part), Buffer.of(slice.length, slice.length >> 8), part)
  }
  return Buffer.concat(blocks)
}

export { u32, u64, put, blob, crc, log }

export function logDatabase(directory: string, records: [string, Buffer?][]) {
  mkdirSync(directory, { recursive: true })
  const manifest = Buffer.concat([
    put(1),
    blob(Buffer.from('leveldb.BytewiseComparator')),
    put(2),
    put(3),
    put(3),
    put(4),
    put(4),
    put(0),
  ])
  const batch = Buffer.concat([
    u64(1),
    u32(records.length),
    ...records.flatMap(([key, value]) => [
      put(value ? 1 : 0),
      blob(Buffer.from(key)),
      ...(value ? [blob(value)] : []),
    ]),
  ])
  writeFileSync(join(directory, 'CURRENT'), 'MANIFEST-000001\n')
  writeFileSync(join(directory, 'MANIFEST-000001'), log(manifest))
  writeFileSync(join(directory, '000003.log'), log(batch))
}
