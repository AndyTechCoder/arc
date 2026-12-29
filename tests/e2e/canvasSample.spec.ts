import { test, expect } from './browser'

// Diagnostic. All frames come from the synthetic canvas below.
async function record(visible: boolean, manual: boolean, spacing: number) {
  const canvas = document.createElement('canvas')
  canvas.width = 160
  canvas.height = 96
  if (visible) {
    canvas.style.cssText = 'position:fixed;inset:30px auto auto 30px;z-index:50000'
    document.body.appendChild(canvas)
  }
  const ctx = canvas.getContext('2d')!
  const stream = canvas.captureStream(manual ? 0 : 20)
  const track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack
  const viewer = document.createElement('video')
  viewer.muted = viewer.playsInline = true
  viewer.srcObject = stream
  let frames = 0
  viewer.requestVideoFrameCallback(function frame() {
    frames++
    if (viewer.srcObject) viewer.requestVideoFrameCallback(frame)
  })
  const parts: Blob[] = []
  const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
  let failure = ''
  recorder.ondataavailable = (event) => parts.push(event.data)
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
    recorder.onerror = (event) => {
      failure = String(event.type)
      resolve()
    }
  })
  const play = viewer.play().catch((e) => {
    failure = String(e)
  })
  const start = performance.now()
  recorder.start()
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = 'hsl(' + i * 29 + ' 63% 53%)'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    if (manual) track.requestFrame()
    await new Promise((resolve) => setTimeout(resolve, spacing))
  }
  recorder.stop()
  await stopped
  const meta = {
    mode: document.visibilityState,
    focus: document.hasFocus(),
    ms: Math.round(performance.now() - start),
    frames,
    w: viewer.videoWidth,
    h: viewer.videoHeight,
    track: track.readyState,
    muted: track.muted,
    bytes: parts.reduce((sum, p) => sum + p.size, 0),
    failure,
  }
  viewer.srcObject = null
  canvas.remove()
  track.stop()
  await play
  return meta
}
test('report real canvas delivery in a normal page and the native browser UI', async ({
  desktop: d,
}) => {
  test.setTimeout(60_000)
  await d.skip()
  const run = async (web: boolean) => {
    for (const [vis, manual, dt] of [
      [false, false, 65],
      [true, false, 65],
      [true, false, 300],
      [true, true, 200],
    ] as const) {
      const result = web
        ? await d.guest('(' + record.toString() + ')(' + [vis, manual, dt].join(',') + ')')
        : await d.page.evaluate('(' + record.toString() + ')(' + [vis, manual, dt].join(',') + ')')
      console.log('CANVAS SAMPLE', web ? 'web' : 'ui', vis, manual, dt, JSON.stringify(result))
    }
  }
  console.log('GPU SAMPLE', JSON.stringify(await d.app.evaluate(({ app }) => app.getGPUFeatureStatus())))
  await run(false)
  await d.open()
  await d.ready('Hotel de Russie')
  await run(true)
  expect(await d.guest('document.title')).toBe('Hotel de Russie')
})
