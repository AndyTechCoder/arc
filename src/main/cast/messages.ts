// Wire format from Open Screen's cast_channel.proto. A channel carries a
// four-byte length followed by one protobuf. The first exchange is binary.
// Application and heartbeat messages use JSON on separate namespaces.
import { BinaryReader, BinaryWriter, WireType } from '@bufbuild/protobuf/wire'

export const prefix = 'urn:x-cast:com.google.cast.'
export const channel = {
  auth: prefix + 'tp.deviceauth',
  connect: prefix + 'tp.connection',
  heartbeat: prefix + 'tp.heartbeat',
  receiver: prefix + 'receiver',
  mirror: prefix + 'webrtc',
  media: prefix + 'media',
}

type Field = Uint8Array | bigint
export class Fields {
  private values = new Map<number, Field[]>()
  constructor(input: Uint8Array) {
    const r = new BinaryReader(input)
    let fields = 0
    while (r.pos < r.len) {
      if (++fields > 8192) throw Error('Cast message has too many fields.')
      const [id, type] = r.tag()
      if (type !== WireType.Varint && type !== WireType.LengthDelimited) {
        r.skip(type, id)
        continue
      }
      const v = type === WireType.Varint ? BigInt(r.uint64()) : r.bytes()
      const group = this.values.get(id)
      if (group) group.push(v)
      else this.values.set(id, [v])
    }
  }
  private one(id: number) {
    const vs = this.values.get(id)
    if (vs && vs.length !== 1) throw Error('Duplicate Cast field.')
    return vs?.[0]
  }
  repeated(id: number) {
    return (this.values.get(id) ?? []).map(requireBytes)
  }
  number(id: number, fallback?: bigint) {
    const value = this.one(id) ?? fallback
    if (typeof value !== 'bigint') throw Error('Invalid number in Cast message.')
    return value
  }
  bytes(id: number) {
    return requireBytes(this.one(id))
  }
  text(id: number) {
    return new TextDecoder('utf-8', { fatal: true }).decode(this.bytes(id))
  }
}
function requireBytes(value: Field | undefined) {
  if (!value || typeof value === 'bigint') throw Error('Missing Cast data.')
  return value
}

export type Envelope = { from: string; to: string; namespace: string; payload: Uint8Array | string }
const limit = 64 * 1024
export function pack({ from, to, namespace, payload }: Envelope) {
  const binary = typeof payload !== 'string'
  const out = new BinaryWriter()
    .tag(1, WireType.Varint)
    .uint32(0)
    .tag(2, WireType.LengthDelimited)
    .string(from)
    .tag(3, WireType.LengthDelimited)
    .string(to)
    .tag(4, WireType.LengthDelimited)
    .string(namespace)
    .tag(5, WireType.Varint)
    .uint32(binary ? 1 : 0)
  if (binary) out.tag(7, WireType.LengthDelimited).bytes(payload)
  else out.tag(6, WireType.LengthDelimited).string(payload)
  const body = out.finish()
  if (body.length > limit) throw Error('Cast message is too large.')
  const bytes = Buffer.alloc(4 + body.length)
  bytes.writeUInt32BE(body.length)
  bytes.set(body, 4)
  return bytes
}

function unpack(message: Uint8Array): Envelope {
  const f = new Fields(message)
  const binary = f.number(5)
  if (f.number(1) > 3n || binary > 1n || f.number(8, 0n)) throw Error('Unsupported Cast envelope.')
  return {
    from: f.text(2),
    to: f.text(3),
    namespace: f.text(4),
    payload: binary ? f.bytes(7) : f.text(6),
  }
}

// Reserve a bounded buffer even if a peer fragments the length or claims
// an enormous payload. Never concatenate accumulated network chunks.
export class MessageReader {
  private bytes = Buffer.alloc(limit + 4)
  private position = 0
  private target = 4
  read(input: Buffer, deliver: (value: Envelope) => void) {
    let start = 0
    while (start < input.length) {
      const count = Math.min(this.target - this.position, input.length - start)
      input.copy(this.bytes, this.position, start, start + count)
      this.position += count
      start += count
      if (this.position !== this.target) continue
      if (this.target === 4) {
        const n = this.bytes.readUInt32BE()
        if (!n || n > limit) throw Error('Invalid Cast packet length.')
        this.target = 4 + n
      } else {
        const message = unpack(Buffer.from(this.bytes.subarray(4, this.target)))
        this.position = 0
        this.target = 4
        deliver(message)
      }
    }
  }
}
