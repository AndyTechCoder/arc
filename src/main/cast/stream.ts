import { createSocket } from 'node:dgram'
import { castDefaults, type CastFrame, type CastEncoding } from '../../shared/cast'
import { Track } from './rtp'

export interface CastEvents {
  ready: (encoding: CastEncoding) => void
  refresh: () => void
  closed: (error?: string) => void
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}
function bound(value: unknown, max: number) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : max
}
function rate(value: unknown) {
  if (typeof value !== 'string') return value
  const [a, b = 1] = value.split('/').map(Number)
  return a / b
}

// Respect smaller decoders. Never let the receiver increase the capture
// quality, select an extra source or change the destination host.
export function acceptStreams(answer: unknown, offered: Track[]) {
  const { udpPort, sendIndexes, ssrcs, constraints } = object(answer)
  if (
    typeof udpPort !== 'number' ||
    !Number.isInteger(udpPort) ||
    udpPort < 1024 ||
    udpPort > 65535 ||
    !Array.isArray(sendIndexes) ||
    !Array.isArray(ssrcs) ||
    sendIndexes.length > offered.length ||
    sendIndexes.length !== ssrcs.length ||
    new Set(sendIndexes).size !== sendIndexes.length ||
    new Set(ssrcs).size !== ssrcs.length
  )
    throw Error('Invalid Cast stream selection.')
  const tracks = sendIndexes.map((index, i) => {
    const receiver = ssrcs[i]
    if (
      !Number.isInteger(index) ||
      !offered[index] ||
      !Number.isInteger(receiver) ||
      receiver < 0 ||
      receiver > 0xffffffff
    )
      throw Error('Invalid Cast track.')
    const track = offered[index]
    track.receiver = receiver
    return track
  })
  if (!tracks.some((t) => t.kind === 'video')) throw Error('Video was declined.')
  const limiter = object(constraints)
  const video = object(limiter.video)
  const audio = object(limiter.audio)
  const caps = object(video.maxDimensions)
  const width = Math.min(
    bound(caps.width, castDefaults.width),
    (bound(caps.height, castDefaults.height) * 16) / 9,
  )
  const blocks = Math.floor(width / 32)
  const fps = bound(rate(caps.frameRate), castDefaults.fps)
  const encoding: CastEncoding = {
    width: blocks * 32,
    height: blocks * 18,
    fps: Math.min(
      fps,
      Math.floor(
        bound(video.maxPixelsPerSecond, castDefaults.width * castDefaults.height * fps) /
          (blocks * blocks * 576),
      ),
    ),
    bitrate: bound(video.maxBitRate, castDefaults.bitrate),
    audioBitrate: tracks.some((t) => t.kind === 'audio')
      ? bound(audio.maxBitRate, castDefaults.audioBitrate)
      : 0,
  }
  if (
    blocks < 5 ||
    encoding.fps < 1 ||
    encoding.bitrate < 64000 ||
    (encoding.audioBitrate &&
      (encoding.audioBitrate < 8000 ||
        bound(audio.maxSampleRate, 48000) < 48000 ||
        bound(audio.maxChannels, 2) < 2))
  )
    throw Error('Incompatible Cast decoder.')
  return { port: udpPort, tracks, encoding }
}

export function startStream(address: string, answer: unknown, offered: Track[], events: CastEvents) {
  const { port, tracks, encoding } = acceptStreams(answer, offered)
  // Bind RTCP and both media clocks once at startup. The shell's time
  // origin may precede a wall clock correction (for example after sleep).
  // Keep the original frame intervals and the time spent in the encoder.
  const epoch = Date.now() - performance.now()
  const clock = () => epoch + performance.now()
  // A queued IPC can only increase the apparent clock offset. Refine
  // that upper bound as the queue drains, keeping audio and video on
  // one timeline without discarding the time spent in the encoder.
  let rendererOrigin = Infinity
  const udp = createSocket('udp4')
  let ended = false
  let connected = false
  let reports: NodeJS.Timeout | undefined
  let wake: NodeJS.Timeout | undefined
  let lastReport = 0
  let lastRefresh = 0
  const burst: Buffer[] = []
  const normal: Buffer[] = []
  function stop() {
    if (ended) return
    ended = true
    clearInterval(reports)
    clearTimeout(wake)
    burst.length = 0
    normal.length = 0
    try {
      udp.close()
    } catch {}
  }
  function fail() {
    if (ended) return
    stop()
    events.closed('Lost connection to the device.')
  }
  function send(data: Buffer) {
    if (!ended)
      try {
        udp.send(data, (error) => {
          if (error) fail()
        })
      } catch {
        fail()
      }
  }
  function drain() {
    wake = undefined
    for (let count = 0; !ended && count < 9; count++) {
      const part = burst.shift() ?? normal.shift()
      if (!part) return
      send(part)
    }
    if (!ended && (burst.length || normal.length)) wake = setTimeout(drain, 2)
  }
  function report() {
    const now = clock()
    if (now - lastReport >= 15000) return fail()
    for (const track of tracks) send(track.report(now))
  }
  function refresh(now: number) {
    if (now - lastRefresh < 300) return
    lastRefresh = now
    events.refresh()
  }
  udp.on('error', fail)
  udp.on('message', (data) => {
    if (ended || data.length > 4096) return
    const now = clock()
    for (const track of tracks) {
      const { alive, resend, refresh: needsKey } = track.feedback(data, now)
      if (alive) lastReport = now
      if (needsKey) refresh(now)
      if (resend.length && burst.length < 128) burst.push(...resend)
    }
    if (!wake) drain()
  })
  // Connected UDP only receives feedback from the negotiated endpoint.
  udp.connect(port, address, () => {
    if (ended) return
    connected = true
    lastReport = clock()
    reports = setInterval(report, 500)
    report()
    if (!ended) events.ready(encoding)
  })
  function frame(value: CastFrame, sentAt: number) {
    if (ended || !connected || !value) return false
    const track = tracks.find((t) => t.kind === value.kind)
    if (!track) return false
    const now = clock()
    if (!Number.isFinite(sentAt)) return false
    rendererOrigin = Math.min(rendererOrigin, now - sentAt)
    value = { ...value, time: rendererOrigin + value.time }
    if (
      now - value.time > 800 ||
      value.time > now + 200 ||
      (normal.length > 650 && value.kind === 'video') ||
      burst.length > 400
    ) {
      if (value.kind === 'video') {
        track.reset()
        refresh(now)
      }
      return false
    }
    try {
      const packets = track.packets(value, now)
      if (value.kind === 'audio') burst.push(...packets)
      else normal.push(...packets)
      if (!wake) drain()
      return !ended && packets.length > 0
    } catch {
      fail()
      return false
    }
  }
  return { stop, frame }
}
