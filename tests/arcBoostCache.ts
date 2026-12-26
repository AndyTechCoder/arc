// An invented Arc Firestore cache. No account data or native LevelDB
// dependency is needed for either the importer or the browser fixtures.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { BinaryWriter, WireType } from '@bufbuild/protobuf/wire'
import { compress } from 'snappyjs'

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
const key = (id: string, collection = 'boosts') =>
  Buffer.from(
    '\x85remote_document\x00\x01\xbe' + collection + '\x00\x01\xbe' + id + '\x00\x01\x80',
    'latin1',
  )
const wire = WireType.LengthDelimited
function value(
  id: string,
  title: string,
  style: object = { css: 'p{color:#109}' },
  site = 'journal.example',
) {
  const doc = new BinaryWriter()
  const name = 'projects/bcny-arc-server/databases/(default)/documents/boosts/' + id
  for (const [k, v] of Object.entries({
    hostPattern: site,
    title,
    isActive: 'true',
    data: JSON.stringify(style),
    creatorID: 'not part of a design',
  })) {
    const data = new BinaryWriter().tag(17, wire).string(v).finish()
    const pair = new BinaryWriter().tag(2, wire).bytes(data).tag(1, wire).string(k).finish()
    doc.tag(2, wire).bytes(pair)
  }
  doc.tag(1, wire).string(name)
  return Buffer.from(new BinaryWriter().tag(2, wire).bytes(doc.finish()).finish())
}
function block(rows: [Buffer, Buffer][], pack = false) {
  let last: Buffer = Buffer.alloc(0)
  const entries = rows.map(([k, v]) => {
    let n = 0
    while (n < last.length && last[n] === k[n]) n++
    last = k
    return Buffer.concat([put(n), put(k.length - n), put(v.length), k.subarray(n), v])
  })
  const raw = Buffer.concat([...entries, u32(0), u32(1)])
  const data = Buffer.concat([pack ? compress(raw) : raw, Buffer.of(pack ? 1 : 0)])
  return Buffer.concat([data, crc(data)])
}
function table() {
  const rows: [Buffer, Buffer][] = ['changed', 'deleted', 'gone', 'kept', 'one'].map((id, i) => [
    Buffer.concat([key(id), u64(256 * (i + 1) + 1)]),
    value(id, id === 'kept' ? 'Library' : 'Obsolete ' + id),
  ])
  const first = rows[0][0],
    last = rows.at(-1)![0]
  const data = block(rows, true)
  const index = block([[last, Buffer.concat([put(0), put(data.length - 5)])]])
  const footer = Buffer.alloc(48)
  Buffer.concat([put(0), put(0), put(data.length), put(index.length - 5)]).copy(footer)
  footer.write('57fb808b247547db', 40, 'hex')
  return { bytes: Buffer.concat([data, index, footer]), first, last }
}

export function boostFolder(dir: string, site = 'journal.example') {
  mkdirSync(dir, { recursive: true })
  const write = (name: string, bytes: string | Buffer) => writeFileSync(join(dir, name), bytes)
  const { bytes, first, last } = table()
  const manifest = Buffer.concat([
    put(1),
    blob(Buffer.from('leveldb.BytewiseComparator')),
    put(2),
    put(4),
    put(3),
    put(5),
    put(4),
    put(5),
    put(7),
    put(1),
    put(2),
    put(bytes.length),
    blob(first),
    blob(last),
    put(7),
    put(0),
    put(3),
    put(123),
    blob(first),
    blob(last),
    put(6),
    put(0),
    put(3),
  ])
  const rows: [Buffer, Buffer?][] = [
    [key('deleted')],
    [key('gone'), Buffer.of(10, 0)],
    [key('other', 'boostSnapshots'), value('other', 'Not a live document')],
    [key('updated', 'users'), value('updated', 'Other collection')],
    [
      key('changed'),
      value(
        'changed',
        'Paperback',
        {
          hostPattern: 'overridden.invalid',
          font: { family: 'Georgia' },
          textZoom: { level: 125 },
          textTransform: 'uppercase',
          css: 'p{color:#109}',
          js: 'not imported',
          zaps: ['#promo'],
          colorScheme: {
            colorWheelDriven: {
              _0: {
                primaryHueDegrees: 200.1,
                primarySaturation: 0.67,
                secondaryHueOffset: 16.8,
                invertLightness: true,
                advancedSettings: {
                  lightnessShift: -0.32,
                  preservedLightness: 0.45,
                  preservedSaturation: 0.86,
                },
              },
            },
          },
          ignored: 'padding'.repeat(10000),
        },
        site,
      ),
    ],
    [key('invalid'), value('different', 'Unmatched document')],
    [key('malformed'), Buffer.of(18, 255, 255)],
    [key('notlocal'), value('notlocal', 'No usable design', { js: 'not imported' })],
  ]
  const batch = Buffer.concat([
    u64(6),
    u32(rows.length),
    ...rows.flatMap(([k, v]) => (v ? [put(1), blob(k), blob(v)] : [put(0), blob(k)])),
  ])
  write('CURRENT', 'MANIFEST-000001\n')
  write('MANIFEST-000001', log(manifest))
  write('000002.ldb', bytes)
  write('000003.ldb', 'Obsolete table')
  write('000003.log', 'Obsolete log')
  write('000004.log', log(batch))
}
