import type { Page } from 'playwright'

export function movieFixture(p: Page, spacing = 65, scale = 1) {
  return p.evaluate(
    async ({ spacing, scale }) => {
      const c = document.createElement('canvas')
      c.width = 160 * scale
      c.height = 96 * scale
      const paint = c.getContext('2d')!
      const stream = c.captureStream(20)
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
      const pieces: Blob[] = []
      recorder.ondataavailable = (e) => pieces.push(e.data)
      const complete = new Promise<void>((resolve) => (recorder.onstop = () => resolve()))
      recorder.start()
      for (let n = 0; n < 8; n++) {
        paint.fillStyle = 'hsl(' + n * 29 + ' 63% 53%)'
        paint.fillRect(0, 0, c.width, c.height)
        await new Promise((r) => setTimeout(r, spacing))
      }
      recorder.stop()
      await complete
      stream.getTracks().forEach((t) => t.stop())
      return Array.from(new Uint8Array(await new Blob(pieces).arrayBuffer()))
    },
    { spacing, scale },
  )
}
