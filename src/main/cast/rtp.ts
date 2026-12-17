// Cast streaming carries encrypted frames over RTP. Each track has its own
// clock, sequence space, encryption key and frame counter. Link both clocks
// to the same timeline through regular RTCP sender reports.
import { createCipheriv, randomBytes, randomInt } from 'node:crypto'
import { castDefaults, type CastFrame } from '../../shared/cast'

type Saved = { time: number; packets: Buffer[]; bytes: number; resent: Map<number, number> }
const payload = 1160
const playout = 400
const ntpOffset = 2208988800
const cachedBytes = 8 * 1024 * 1024
const maxAge = 1200
export class Track {
  private readonly mask = randomBytes(16)
  private readonly key = randomBytes(16)
  private readonly firstTimestamp = randomInt(0x100000000)
  private sequence = randomInt(0x10000)
  private frame = 0
  private packetCount = 0
  private octets = 0
  private cache = new Map<number, Saved>()
  private retained = 0
  private last = -Infinity
  private needKey = true
  private readonly audio: boolean
  readonly ssrc = randomInt(1024, 0x7ffffffe)
  receiver?: number

  constructor(readonly kind: CastFrame['kind']) {
    this.audio = kind === 'audio'
  }

  offer(index: number) {
    const { width, height, fps, bitrate, audioBitrate } = castDefaults
    const common = {
      index,
      ssrc: this.ssrc,
      targetDelay: playout,
      rtpProfile: 'cast',
      aesKey: this.key.toString('hex'),
      aesIvMask: this.mask.toString('hex'),
      rtpExtensions: [],
    }
    // Chrome's legacy assignments are necessary on Android TV receivers.
    return this.audio
      ? {
          ...common,
          type: 'audio_source',
          codecName: 'opus',
          rtpPayloadType: 127,
          timeBase: '1/48000',
          channels: 2,
          bitRate: audioBitrate,
        }
      : {
          ...common,
          type: 'video_source',
          codecName: 'vp8',
          rtpPayloadType: 96,
          timeBase: '1/90000',
          maxFrameRate: String(fps),
          maxBitRate: bitrate,
          resolutions: [{ width, height }],
        }
  }

  private ticks(time: number) {
    return (this.firstTimestamp + Math.round(time * (this.audio ? 48 : 90))) >>> 0
  }

  report(now: number) {
    this.trim(now)
    const packet = Buffer.alloc(28)
    packet.writeUInt32BE(0x80c80006)
    packet.writeUInt32BE(this.ssrc, 4)
    packet.writeUInt32BE((Math.floor(now / 1000) + ntpOffset) >>> 0, 8)
    packet.writeUInt32BE(Math.floor(((now % 1000) * 0x100000000) / 1000), 12)
    packet.writeUInt32BE(this.ticks(now), 16)
    packet.writeUInt32BE(this.packetCount >>> 0, 20)
    packet.writeUInt32BE(this.octets >>> 0, 24)
    return packet
  }

  private trim(now: number) {
    for (const [id, item] of this.cache) {
      if (now - item.time <= maxAge && this.retained <= cachedBytes && this.cache.size <= 64) break
      this.retained -= item.bytes
      this.cache.delete(id)
    }
  }

  private count(packet: Buffer) {
    packet.writeUInt16BE(this.sequence++ & 0xffff, 2)
    this.packetCount++
    this.octets += packet.length - (packet[12] & 1 ? 23 : 19)
    return packet
  }

  reset() {
    this.needKey = true
  }

  packets({ kind, time, key, data }: CastFrame, now: number) {
    if (
      kind !== this.kind ||
      !Number.isFinite(time) ||
      time <= this.last ||
      !(data instanceof Uint8Array) ||
      !data.length ||
      data.length > 2 * 1024 * 1024
    )
      return []
    if (this.frame > 0xffffffff) throw Error('Cast stream needs new keys.')
    const independent = this.audio || key
    if (this.needKey && !independent) return []
    this.needKey = false
    this.last = time
    const id = this.frame++
    const iv = Buffer.from(this.mask)
    iv.writeUInt32BE((id ^ iv.readUInt32BE(8)) >>> 0, 8)
    const cipher = createCipheriv('aes-128-ctr', this.key, iv)
    const encrypted = cipher.update(data)
    cipher.final()
    const stamp = this.ticks(time)
    const packets: Buffer[] = []
    const max = Math.ceil(encrypted.length / payload) - 1
    for (let i = 0; i <= max; i++) {
      const delay = i === 0 && id === 0
      const bytes = encrypted.subarray(i * payload, (i + 1) * payload)
      const header = delay ? 23 : 19
      const part = Buffer.allocUnsafe(header + bytes.length)
      part[0] = 0x80
      part[1] = (this.audio ? 127 : 96) | (i === max ? 0x80 : 0)
      part.writeUInt32BE(stamp, 4)
      part.writeUInt32BE(this.ssrc, 8)
      part[12] = 0x40 | (independent ? 0x80 : 0) | (delay ? 1 : 0)
      part[13] = id
      part.writeUInt16BE(i, 14)
      part.writeUInt16BE(max, 16)
      part[18] = independent ? id : id - 1
      if (delay) {
        part.writeUInt16BE(0x0402, 19)
        part.writeUInt16BE(playout, 21)
      }
      bytes.copy(part, header)
      packets.push(this.count(part))
    }
    this.retained += encrypted.length
    this.cache.set(id & 255, { time: now, packets, bytes: encrypted.length, resent: new Map() })
    this.trim(now)
    return packets
  }

  // Only return copies of previously sent ciphertext. The frame controls
  // and payload never change when a loss report causes retransmission.
  feedback(data: Buffer, now: number) {
    const resend: Buffer[] = []
    let alive = false
    let refresh = false
    let work = 256
    this.trim(now)
    let offset = 0
    while (offset + 8 <= data.length && work > 0) {
      const size = 4 * (data.readUInt16BE(offset + 2) + 1)
      if (size < 8 || offset + size > data.length || (data[offset] & 0xe0) !== 0x80) break
      const packet = data.subarray(offset, offset + size)
      offset += size
      if (packet.readUInt32BE(4) !== this.receiver) continue
      const format = packet[0] & 31
      if ((packet[1] === 201 && size >= 8 + 24 * format) || packet[1] === 207) {
        alive = true
        continue
      }
      if (packet[1] !== 206 || size < 12 || packet.readUInt32BE(8) !== this.ssrc) continue
      if (format === 1) {
        alive = true
        refresh = !this.audio
        continue
      }
      if (
        format !== 15 ||
        size < 20 ||
        packet.readUInt32BE(12) !== 0x43415354 ||
        size < 20 + packet[17] * 4
      )
        continue
      alive = true
      for (let i = 0; i < packet[17] && work > 0; i++) {
        const at = 20 + 4 * i
        const item = this.cache.get(packet[at])
        if (!item) {
          if (!this.audio) refresh = true
          continue
        }
        const first = packet.readUInt16BE(at + 1)
        const mask = packet[at + 3]
        const copy = (index: number) => {
          work--
          if (index >= item.packets.length || now - (item.resent.get(index) ?? -Infinity) < 50) return
          item.resent.set(index, now)
          resend.push(this.count(Buffer.from(item.packets[index])))
        }
        if (first === 65535) {
          if (item.packets.length > work) refresh = !this.audio
          else for (let j = 0; j < item.packets.length; j++) copy(j)
        } else {
          copy(first)
          for (let bit = 0; bit < 8 && work > 0; bit++) if (mask & (1 << bit)) copy(first + bit + 1)
        }
      }
    }
    return { alive, refresh, resend }
  }
}
