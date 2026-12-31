import assert from 'node:assert/strict'
import test from 'node:test'
import { challenge, verifyDevice } from '../../src/main/cast/identity'
import { channel, Fields, MessageReader, pack, type Envelope } from '../../src/main/cast/messages'
import { castDevice } from '../fixtures/castDevice'

test('a Cast channel is bounded and can read a split length followed by two complete envelopes', () => {
  const reader = new MessageReader()
  const a = {
    from: 'sender-0',
    to: 'receiver-0',
    namespace: channel.auth,
    payload: Buffer.from([0, 4, 9]),
  }
  const b = { ...a, namespace: channel.mirror, payload: '{"type":"OFFER"}' }
  const bytes = Buffer.concat([pack(a), pack(b), pack(b)])
  const found: Envelope[] = []
  for (const chunk of [bytes.subarray(0, 2), bytes.subarray(2, 23), bytes.subarray(23)]) {
    reader.read(chunk, (message) => found.push(message))
  }
  assert.deepEqual(found, [a, b, b])
  assert.throws(() => reader.read(Buffer.alloc(4, 255), () => {}), /length/)
  assert.throws(() => pack({ ...b, payload: 'x'.repeat(70000) }), /large/)
  assert.throws(() => new Fields(Buffer.from([10, 2, 1])))
  assert.throws(() => new Fields(Buffer.from([8, 1, 8, 2])).number(1), /Duplicate/)
})

test('a receiver must sign a fresh nonce and the current transport certificate, pass its chain and avoid revocation', () => {
  const { nonce, payload } = challenge()
  assert.deepEqual(Buffer.from(new Fields(new Fields(payload).bytes(1)).bytes(2)), nonce)
  const { roots, peer, reply } = castDevice()
  const response = reply(nonce)
  verifyDevice(response, nonce, peer, roots)
  assert.throws(() => verifyDevice(response, nonce, peer), /verify/)
  assert.throws(() => verifyDevice(response, challenge().nonce, peer, roots), /verify/)
  assert.throws(() => verifyDevice(response, nonce, roots.revocation, roots), /verify/)
  assert.throws(() => verifyDevice(reply(nonce, true), nonce, peer, roots), /verify/)
  response[12] ^= 1
  assert.throws(() => verifyDevice(response, nonce, peer, roots))
})

import type { Answer } from 'dns-packet'
import { advertisement, localCastAddress } from '../../src/main/cast/discovery'

test('the Cast chooser only accepts a video receiver on the advertising local host at the standard service port', () => {
  const nets = {
    en0: [
      {
        family: 'IPv4' as const,
        address: '192.168.31.44',
        cidr: '192.168.31.44/24',
        netmask: '255.255.255.0',
        internal: false,
        mac: '00:00:00:00:00:01',
      },
    ],
  }
  const ip = '192.168.31.45'
  assert.ok(localCastAddress(ip, nets))
  for (const address of [
    '127.0.0.1',
    '192.168.31.0',
    '192.168.31.255',
    '192.168.30.1',
    '192.168.31.44',
    '8.8.8.8',
    'view.local',
    'fe80::2',
  ]) {
    assert.equal(localCastAddress(address, nets), false)
  }
  const instance = 'lounge._googlecast._tcp.local.'
  function records(port = 8009, flags = 5): Answer[] {
    return [
      { name: '_googlecast._tcp.local', type: 'PTR', data: instance, ttl: 120 },
      { name: instance, type: 'SRV', data: { port, priority: 0, weight: 0, target: 'Lounge.local' } },
      {
        name: instance,
        type: 'TXT',
        data: [Buffer.from('fn=Living\u202e Room'), Buffer.from('ca=' + flags)],
        ttl: 20,
      },
      { name: 'lounge.local.', type: 'A', data: ip },
    ]
  }
  assert.deepEqual(advertisement(records(), ip), { name: 'Living  Room', address: ip, ttl: 20 })
  assert.equal(advertisement(records(), '192.168.31.46'), undefined)
  assert.equal(advertisement(records(22), ip), undefined)
  assert.equal(advertisement(records(8009, 4), ip), undefined)
  assert.equal(advertisement(records().slice(1), ip), undefined)
  assert.equal(advertisement(records().slice(0, -1), ip), undefined)
})

import { createDecipheriv, randomBytes } from 'node:crypto'
import { Track } from '../../src/main/cast/rtp'

function decipher(
  { aesKey, aesIvMask }: { aesKey: string; aesIvMask: string },
  id: number,
  packets: Buffer[],
) {
  const iv = Buffer.from(aesIvMask, 'hex')
  for (let i = 0; i < 4; i++) iv[11 - i] ^= id >>> (i * 8)
  const decrypt = createDecipheriv('aes-128-ctr', Buffer.from(aesKey, 'hex'), iv)
  return Buffer.concat([
    ...packets.map((p) => decrypt.update(p.subarray(p[12] & 1 ? 23 : 19))),
    decrypt.final(),
  ])
}

test('RTP framing encrypts each frame as one unit, uses a shared audio/video reference clock and wraps only the wire ID', () => {
  const video = new Track('video')
  const audio = new Track('audio')
  const offer = video.offer(1)
  const voices = audio.offer(0)
  assert.notEqual(offer.aesKey, voices.aesKey)
  assert.equal(offer.codecName, 'vp8')
  assert.equal(voices.codecName, 'opus')
  const t = 1750000000250
  const a = audio.report(t)
  const v = video.report(t)
  assert.equal(v.readUInt32BE(8), 2208988800 + Math.floor(t / 1000))
  assert.equal(v.readUInt32BE(12), 0x40000000)
  assert.deepEqual(v.subarray(8, 16), a.subarray(8, 16))
  const data = randomBytes(3222)
  const frame = { kind: 'video' as const, time: t + 20, key: true, data }
  assert.deepEqual(video.packets({ ...frame, key: false }, t), [])
  const packets = video.packets(frame, t)
  const sound = audio.packets({ ...frame, kind: 'audio', data: data.subarray(0, 121) }, t)
  assert.equal((packets[0].readUInt32BE(4) - v.readUInt32BE(16)) >>> 0, 1800)
  assert.equal((sound[0].readUInt32BE(4) - a.readUInt32BE(16)) >>> 0, 960)
  assert.equal(packets.length, 3)
  assert.equal(packets[0].readUInt32BE(19), 0x04020190)
  assert.deepEqual(
    packets.map((p) => p[12]),
    [0xc1, 0xc0, 0xc0],
  )
  assert.deepEqual(
    packets.map((p) => p[1]),
    [96, 96, 224],
  )
  assert.deepEqual(
    packets.map((p) => p.readUInt16BE(14)),
    [0, 1, 2],
  )
  assert.deepEqual(
    packets.map((p) => p.readUInt16BE(16)),
    [2, 2, 2],
  )
  assert.notDeepEqual(packets[0].subarray(23, 73), data.subarray(0, 50))
  assert.deepEqual(decipher(offer, 0, packets), data)
  assert.deepEqual(decipher(voices, 0, sound), data.subarray(0, 121))
  assert.equal(video.report(t + 500).readUInt32BE(24), data.length)
  for (let i = 1; i <= 256; i++) {
    const more = video.packets({ ...frame, time: frame.time + 34 * i, key: false }, t + 34 * i)
    assert.equal(more[0][12], 64)
    assert.equal(more[0][13], i & 255)
    assert.equal(more[0][18], (i - 1) & 255)
    assert.deepEqual(decipher(offer, i, more), data)
    if (i === 256) assert.notDeepEqual(more[1].subarray(19), packets[1].subarray(19))
  }
})

test('loss feedback is bounded, honors both SSRCs and can request an immediate fresh video frame', () => {
  const track = new Track('video')
  track.receiver = 12345678
  const t = Date.now()
  const original = track.packets({ kind: 'video', data: randomBytes(3300), key: true, time: t }, t)
  const nack = Buffer.from('8fce0005000000000000000043415354ff01019000000002', 'hex')
  nack.writeUInt32BE(track.receiver, 4)
  assert.equal(track.feedback(nack, t).alive, false)
  nack.writeUInt32BE(track.ssrc, 8)
  const retransmit = track.feedback(nack, t + 1)
  assert.ok(retransmit.alive)
  assert.equal(retransmit.resend.length, 2)
  assert.notEqual(retransmit.resend[0].readUInt16BE(2), original[0].readUInt16BE(2))
  assert.deepEqual(retransmit.resend[0].subarray(4), original[0].subarray(4))
  assert.deepEqual(retransmit.resend[1].subarray(4), original[2].subarray(4))
  assert.equal(track.feedback(nack, t + 20).resend.length, 0)
  nack.writeUInt16BE(65535, 21)
  const pli = Buffer.from(nack.subarray(0, 12))
  pli.writeUInt32BE(0x81ce0002)
  const whole = track.feedback(Buffer.concat([nack, pli]), t + 100)
  assert.equal(whole.refresh, true)
  assert.equal(whole.resend.length, 3)
  assert.equal(track.feedback(nack, t + 3000).resend.length, 0)
  assert.equal(track.feedback(nack.subarray(0, 21), t).alive, false)
  nack.writeUInt32BE(42, 4)
  assert.equal(track.feedback(nack, t).alive, false)
})

import { connect } from 'node:tls'
import { once } from 'node:events'
import { negotiate } from '../../src/main/cast/connection'
import { acceptStreams } from '../../src/main/cast/stream'
import { castReceiver } from '../fixtures/castReceiver'

test('the receiver can reduce video resources or decline audio, but cannot redirect the sender or duplicate a track', () => {
  const tracks = [new Track('audio'), new Track('video')]
  const answer = {
    udpPort: 4000,
    sendIndexes: [1],
    ssrcs: [4],
    constraints: {
      video: { maxDimensions: { width: 970, height: 540, frameRate: '24/1' }, maxBitRate: 2000000 },
    },
  }
  const { encoding } = acceptStreams(answer, tracks)
  assert.deepEqual(encoding, { width: 960, height: 540, fps: 24, bitrate: 2000000, audioBitrate: 0 })
  for (const udpPort of [-1, 0, 80, 443, 65536, '3351'])
    assert.throws(() => acceptStreams({ ...answer, udpPort }, tracks))
  for (const sendIndexes of [[1, 1], [0], [2], ['1']])
    assert.throws(() =>
      acceptStreams({ ...answer, sendIndexes, ssrcs: sendIndexes.map((_, i) => i) }, tracks),
    )
})

test(
  'loopback TLS launch, media negotiation, real UDP and clean stop never release a frame to an untrusted peer',
  { timeout: 10000 },
  async (t) => {
    const tv = await castReceiver()
    t.after(() => tv.close())
    const dial = () => connect({ host: '127.0.0.1', port: tv.port, rejectUnauthorized: false })
    const denied = await new Promise<string | undefined>((resolve) => {
      negotiate(dial(), true, {
        ready: () => resolve('Unexpected stream'),
        closed: resolve,
        refresh: () => {},
      })
    })
    assert.match(denied ?? '', /verify/)
    assert.deepEqual(tv.traces, ['auth'])
    const source = randomBytes(3200)
    const packets: Buffer[] = []
    const reports: number[] = []
    let failure: string | undefined
    const frame = { kind: 'video' as const, data: source, time: 12000, key: true }
    const accepted: boolean[] = []
    const session = negotiate(
      dial(),
      true,
      {
        ready: () => {
          // A separate renderer clock must still preserve the age of an
          // encoded sample and reject deltas until a fresh keyframe arrives.
          // The first IPC may sit in a busy browser queue. It predates
          // this burst by 450ms and cannot set the offset forever.
          accepted.push(
            session.frame({ ...frame, key: false, time: 11550 }, 11550),
            session.frame({ ...frame, time: 11000 }, 12000),
            session.frame({ ...frame, time: 13000 }, 12000),
            session.frame({ ...frame, key: false }, 12000),
            session.frame(frame, 12000),
            session.frame(frame, 12000),
          )
        },
        refresh: () => {},
        closed: (error) => {
          failure = error
        },
      },
      (data, nonce, peer) => verifyDevice(data, nonce, peer, tv.roots),
    )
    t.after(() => session.stop())
    while (packets.length < 3) {
      const [packet] = (await once(tv.udp, 'message')) as [Buffer]
      if (packet[1] === 200) reports.push(packet.readUInt32BE(4))
      else packets.push(packet)
    }
    const stopped = once(tv.server, 'close')
    session.stop()
    tv.server.close()
    await stopped
    assert.deepEqual(accepted, [false, false, false, false, true, false])
    assert.equal(session.frame(frame, 12000), false)
    assert.equal(failure, undefined)
    assert.deepEqual(tv.traces, [
      'auth',
      'auth',
      'CONNECT',
      'GET_STATUS',
      'LAUNCH',
      'CONNECT',
      'OFFER',
      'PONG',
      'STOP',
      'stopped',
    ])
    assert.deepEqual(
      reports,
      tv.tracks.map((track) => track.ssrc),
    )
    assert.deepEqual(decipher(tv.tracks[1], 0, packets), source)
  },
)
