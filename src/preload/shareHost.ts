import { ipcRenderer } from 'electron'
import type { DisplaySample } from '../shared/display'

// Capture lives in the trusted window, so closing the indicator always
// revokes the native source, even if the remote page keeps every clone.
// Browser and page exchange transferable streams locally, with backpressure.
// No desktop IDs, paths, window titles or privileged callbacks cross over.
declare const MediaStreamTrackProcessor: {
  new (options: { track: MediaStreamTrack; maxBufferSize?: number }): {
    readable: ReadableStream<VideoFrame | AudioData>
  }
}
// WebCodecs objects cannot cross the page's agent cluster. Keep sample
// timing and layout, copy just the visible pixels, and return the native
// frame to Chromium as soon as the copy has completed.
async function sample(frame: VideoFrame | AudioData): Promise<DisplaySample> {
  try {
    if (frame instanceof VideoFrame) {
      const { format, timestamp, displayWidth, displayHeight, visibleRect } = frame
      if (!visibleRect) throw new Error('Missing video surface')
      const options: VideoFrameCopyToOptions = format ? {} : { format: 'RGBA' }
      const data = new ArrayBuffer(frame.allocationSize(options))
      const layout = await frame.copyTo(data, options)
      return {
        kind: 'video',
        data,
        init: {
          codedWidth: visibleRect.width,
          codedHeight: visibleRect.height,
          displayWidth,
          displayHeight,
          timestamp,
          format: format ?? 'RGBA',
          layout,
        },
      }
    }
    const { timestamp, numberOfFrames, numberOfChannels, sampleRate } = frame
    const format = 'f32-planar'
    const bytes = frame.allocationSize({ format, planeIndex: 0 })
    const data = new ArrayBuffer(bytes * numberOfChannels)
    for (let planeIndex = 0; planeIndex < numberOfChannels; planeIndex++)
      frame.copyTo(new Uint8Array(data, bytes * planeIndex, bytes), { format, planeIndex })
    return {
      kind: 'audio',
      init: { timestamp, numberOfChannels, numberOfFrames, sampleRate, data, format },
    }
  } finally {
    frame.close()
  }
}

// One output per kind lasts for the whole presentation. Switching a tab
// swaps the reader, without ending a sender already attached to a call.
function outlet(track: MediaStreamTrack, onEnd: () => void) {
  const kind = track.kind
  const { width, height, frameRate, displaySurface } = track.getSettings()
  const { readable, writable } = new TransformStream<DisplaySample, DisplaySample>()
  const writer = writable.getWriter()
  let input: MediaStreamTrack | undefined
  let reader: ReadableStreamDefaultReader<VideoFrame | AudioData> | undefined
  let repeat: number | undefined
  let disposed = false
  function release() {
    clearTimeout(repeat)
    if (reader) void reader.cancel().catch(() => {})
    reader = undefined
    input?.stop()
    input = undefined
  }
  async function pump(source: MediaStreamTrack) {
    const processor = new MediaStreamTrackProcessor({
      track: source,
      maxBufferSize: kind === 'video' ? 1 : 8,
    })
    const current = (reader = processor.readable.getReader())
    try {
      while (input === source) {
        const { value, done } = await current.read()
        if (done) break
        if (input !== source) {
          value.close()
          return
        }
        const next = await sample(value)
        if (input !== source) return
        clearTimeout(repeat)
        await writer.write(next)
        if (input !== source) return
        // A static tab produces frames only on damage. A video or call
        // attached after the first frame still needs to receive a picture.
        if (next.kind === 'video') {
          const start = performance.now()
          const refresh = async () => {
            if (input !== source || disposed) return
            try {
              if (!source.muted)
                await writer.write({
                  ...next,
                  init: {
                    ...next.init,
                    timestamp: next.init.timestamp + Math.round((performance.now() - start) * 1000),
                  },
                })
              if (input === source && !disposed) repeat = window.setTimeout(refresh, 900)
            } catch {
              if (input === source) onEnd()
            }
          }
          repeat = window.setTimeout(refresh, 350)
        }
      }
    } finally {
      if (input === source && kind === 'video') onEnd()
    }
  }
  function use(source: MediaStreamTrack) {
    release()
    input = source
    if (kind === 'video')
      source.addEventListener(
        'ended',
        () => {
          if (input === source) onEnd()
        },
        { once: true },
      )
    void pump(source).catch(() => {})
    // The native track can start before the processor attaches to it.
    // Request a refresh on quiet surfaces, including hidden tabs.
    if (kind === 'video') void source.applyConstraints({ frameRate: { min: 1 } }).catch(() => {})
  }
  use(track)
  return {
    use,
    bundle: { kind, settings: { width, height, frameRate, displaySurface }, readable },
    close() {
      disposed = true
      release()
      void writer.close().catch(() => {})
    },
  }
}

type Share = { outputs: ReturnType<typeof outlet>[]; port?: MessagePort }
const live = new Map<string, Share>()
function end(id: string) {
  const entry = live.get(id)
  if (!entry) return
  live.delete(id)
  entry.port?.close()
  for (const output of entry.outputs) output.close()
  ipcRenderer.send('arc:display-ended', id)
}
ipcRenderer.on('arc:release-display', (_, id: string) => end(id))
ipcRenderer.on('arc:start-display', async (_, { id, audio }: { id: string; audio: boolean }) => {
  const entry: Share = live.get(id) ?? { outputs: [] }
  live.set(id, entry)
  let stream: MediaStream | undefined
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio })
    if (live.get(id) !== entry) {
      for (const track of stream.getTracks()) track.stop()
      return
    }
    const tracks = stream.getTracks()
    if (entry.outputs.length) {
      if (entry.outputs.some((o) => !tracks.some((t) => t.kind === o.bundle.kind)))
        throw Error('Capture tracks changed')
      for (const track of tracks) {
        const output = entry.outputs.find((o) => o.bundle.kind === track.kind)
        if (output) output.use(track)
        else track.stop()
      }
      ipcRenderer.send('arc:display-changed', id)
      return
    }
    const channel = new MessageChannel()
    entry.port = channel.port1
    for (const track of tracks) entry.outputs.push(outlet(track, () => end(id)))
    ipcRenderer.postMessage('arc:display-channel', id, [channel.port2])
    channel.port1.postMessage(
      entry.outputs.map((o) => o.bundle),
      entry.outputs.map((o) => o.bundle.readable),
    )
  } catch (error) {
    for (const track of stream?.getTracks() ?? []) track.stop()
    console.warn(
      'Screen sharing failed',
      error instanceof Error ? error.name + ': ' + error.message : '',
    )
    end(id)
  }
})
