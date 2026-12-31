import { ipcRenderer } from 'electron'
import type { CastEncoding, CastFrame } from '../shared/cast'
import { CastAudioClock } from '../shared/castAudio'

// Source frames never go to the displayed site. The sandboxed browser
// window encodes them with Chromium WebCodecs. Only VP8 and Opus access
// units cross into the main process for packetization and encryption.
declare const MediaStreamTrackProcessor: {
  new (options: { track: MediaStreamTrack; maxBufferSize: number }): {
    readable: ReadableStream<VideoFrame | AudioData>
  }
}

function createCapture(id: string, audio: boolean) {
  let media: MediaStream | undefined
  let settings: CastEncoding | undefined
  let started = false
  let closed = false
  let video: VideoEncoder | undefined
  let sound: AudioEncoder | undefined
  let mixer: AudioContext | undefined
  const readers: ReadableStreamDefaultReader<VideoFrame | AudioData>[] = []
  let repeat: number | undefined
  let refresh = () => {}
  function close() {
    if (closed) return
    closed = true
    clearInterval(repeat)
    for (const reader of readers) void reader.cancel().catch(() => {})
    for (const track of media?.getTracks() ?? []) track.stop()
    if (video && video.state !== 'closed') video.close()
    if (sound && sound.state !== 'closed') sound.close()
    if (mixer) void mixer.close().catch(() => {})
    refresh = () => {}
    live.delete(id)
  }
  function failed() {
    if (closed) return
    close()
    ipcRenderer.send('arc:cast-sample', id)
  }
  function emit(
    kind: CastFrame['kind'],
    chunk: EncodedVideoChunk | EncodedAudioChunk,
    timestamp = chunk.timestamp,
  ) {
    if (closed) return
    const data = new Uint8Array(chunk.byteLength)
    chunk.copyTo(data)
    const time = timestamp / 1000
    const sample: CastFrame = { kind, key: chunk.type === 'key', time, data }
    ipcRenderer.send('arc:cast-sample', id, sample, performance.now())
  }
  function read(track: MediaStreamTrack) {
    const input = new MediaStreamTrackProcessor({
      track,
      maxBufferSize: track.kind === 'audio' ? 12 : 1,
    })
    const reader = input.readable.getReader()
    readers.push(reader)
    return reader
  }
  async function picture(track: MediaStreamTrack, params: CastEncoding) {
    const { width, height, fps, bitrate } = params
    const surface = new OffscreenCanvas(width, height)
    const draw = surface.getContext('2d', { alpha: false })
    if (!draw) return failed()
    const encoder = (video = new VideoEncoder({
      output: (chunk) => emit('video', chunk),
      error: failed,
    }))
    encoder.configure({
      codec: 'vp8',
      width,
      height,
      bitrate,
      framerate: fps,
      latencyMode: 'realtime',
      bitrateMode: 'variable',
    })
    const reader = read(track)
    let keyAt = -Infinity
    let last = -Infinity
    let ready = false
    // encodeQueueSize falls as soon as the codec accepts the work, even
    // if delivery lags by seconds. Leave new frames in the processor's
    // one-frame buffer until the current picture has finished encoding.
    let pending: Promise<void> | undefined
    function encode() {
      if (closed || !ready || track.muted || pending) return
      last = performance.now()
      const keyFrame = last - keyAt >= 1500
      if (keyFrame) keyAt = last
      const output = new VideoFrame(surface, { timestamp: Math.round(last * 1000) })
      try {
        encoder.encode(output, { keyFrame })
        pending = encoder
          .flush()
          .catch(failed)
          .finally(() => {
            pending = undefined
          })
      } finally {
        output.close()
      }
    }
    refresh = () => {
      keyAt = -Infinity
      try {
        encode()
      } catch {
        failed()
      }
    }
    // Keep static tabs visible and service picture-loss indications even
    // when there has been no paint since the last keyframe.
    repeat = window.setInterval(() => {
      if (performance.now() - last > 800) refresh()
    }, 500)
    void track.applyConstraints({ frameRate: { min: 1, max: fps } }).catch(() => {})
    while (!closed) {
      if (pending) await pending
      const wait = last + 1000 / fps - performance.now()
      if (wait > 1) await new Promise((resolve) => setTimeout(resolve, wait))
      if (closed) break
      const { value, done } = await reader.read()
      if (done) break
      try {
        // A refresh may have started while read() waited for a paint.
        if (closed || !(value instanceof VideoFrame) || pending) continue
        const scale = Math.min(width / value.displayWidth, height / value.displayHeight)
        const w = Math.round(value.displayWidth * scale),
          h = Math.round(value.displayHeight * scale)
        draw.fillStyle = 'black'
        draw.fillRect(0, 0, width, height)
        draw.drawImage(value, Math.floor((width - w) / 2), Math.floor((height - h) / 2), w, h)
        ready = true
        encode()
      } finally {
        value.close()
      }
    }
    failed()
  }
  async function samples(input: MediaStreamTrack, bitrate: number) {
    // The device's default output may be mono or 44.1 kHz. Resample once
    // through Web Audio without routing a second copy to local speakers.
    let track = input
    const { sampleRate, channelCount } = input.getSettings()
    if (sampleRate !== 48000 || channelCount !== 2) {
      const context = (mixer = new AudioContext({ sampleRate: 48000 }))
      const source = context.createMediaStreamSource(new MediaStream([input]))
      const output = context.createMediaStreamDestination()
      source.connect(output)
      await context.resume()
      if (closed) return
      track = output.stream.getAudioTracks()[0]
    }
    const clock = new CastAudioClock()
    const encoder = (sound = new AudioEncoder({
      output: (chunk) => {
        const timestamp = clock.output(chunk.timestamp)
        if (timestamp !== undefined) emit('audio', chunk, timestamp)
      },
      error: failed,
    }))
    encoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate })
    const reader = read(track)
    while (!closed) {
      const { value, done } = await reader.read()
      if (done) break
      try {
        if (closed || !(value instanceof AudioData) || encoder.encodeQueueSize > 18) continue
        const now = performance.now() * 1000
        const data = new Float32Array(value.numberOfFrames * 2)
        for (let channel = 0; channel < 2; channel++) {
          const planeIndex = Math.min(channel, value.numberOfChannels - 1)
          value.copyTo(data.subarray(channel * value.numberOfFrames), {
            planeIndex,
            format: 'f32-planar',
          })
        }
        const part = new AudioData({
          data,
          format: 'f32-planar',
          numberOfChannels: 2,
          numberOfFrames: value.numberOfFrames,
          sampleRate: 48000,
          timestamp: clock.input(value.numberOfFrames, value.timestamp, now),
        })
        try {
          encoder.encode(part)
        } finally {
          part.close()
        }
      } finally {
        value.close()
      }
    }
  }
  function begin() {
    if (started || closed || !settings || !media) return
    started = true
    const image = media.getVideoTracks()[0],
      voice = media.getAudioTracks()[0]
    if (!image) return failed()
    image.addEventListener('ended', failed, { once: true })
    void picture(image, settings).catch(failed)
    if (voice && settings.audioBitrate) void samples(voice, settings.audioBitrate).catch(failed)
    else voice?.stop()
  }
  void navigator.mediaDevices
    .getDisplayMedia({ video: true, audio })
    .then((stream) => {
      if (closed) {
        for (const track of stream.getTracks()) track.stop()
        return
      }
      media = stream
      begin()
    })
    .catch(failed)
  return {
    close,
    refresh: () => refresh(),
    enable: (value: CastEncoding) => {
      settings = value
      begin()
    },
  }
}
const live = new Map<string, ReturnType<typeof createCapture>>()
ipcRenderer.on('arc:cast-capture', (_, id: string, audio: boolean) =>
  live.set(id, createCapture(id, audio)),
)
ipcRenderer.on('arc:cast-encode', (_, id: string, value: CastEncoding) => live.get(id)?.enable(value))
ipcRenderer.on('arc:cast-release', (_, id: string) => live.get(id)?.close())
ipcRenderer.on('arc:cast-refresh', (_, id: string) => live.get(id)?.refresh())
