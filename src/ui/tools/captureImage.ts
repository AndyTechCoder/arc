import { portraitTint, sliderTint, scaleBox, type Box } from '../../shared/capture'
import type { Preferences } from '../../shared/types'
import type { PortraitInput } from './portraitWorker'

export function canvas(size: { width: number; height: number }) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(size.width))
  canvas.height = Math.max(1, Math.round(size.height))
  return canvas
}

export function cropImage(source: HTMLImageElement, box: Box, frame: Box) {
  const rect = scaleBox(box, source.naturalWidth / frame.width, source.naturalHeight / frame.height)
  const result = canvas(rect)
  result
    .getContext('2d')!
    .drawImage(
      source,
      Math.round(rect.x),
      Math.round(rect.y),
      result.width,
      result.height,
      0,
      0,
      result.width,
      result.height,
    )
  return result.toDataURL('image/png')
}

export const stops = [
  '#ffd9d8',
  '#ffc0d2',
  '#ffa0cb',
  '#fe7fc3',
  '#ee70bf',
  '#de65b4',
  '#f9609a',
  '#ff4e6f',
  '#ff4c4f',
  '#ff5e37',
  '#ff7617',
  '#ff9f03',
  '#ffc601',
  '#f1e41d',
  '#a4fa50',
  '#24fe76',
  '#00f6b5',
  '#0dd9e9',
  '#40b5f1',
  '#5b8ed0',
  '#6274b5',
]

export function renderColor(input: string) {
  const pen = canvas({ width: 1, height: 1 }).getContext('2d')!
  pen.fillStyle = '#5070eb'
  if (CSS.supports('color', input)) pen.fillStyle = input
  pen.fillRect(0, 0, 1, 1)
  const bytes = pen.getImageData(0, 0, 1, 1).data
  return (
    '#' +
    Array.from(bytes.slice(0, 3))
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
  )
}
export function portraitColors(background: string, colors: string[], settings: Preferences['portrait']) {
  if (settings.mode === 'theme' || settings.mode === 'wallpaper')
    return colors.length ? colors : ['#e3c5fb', '#909bea']
  const color = settings.mode === 'site' ? renderColor(background) : sliderTint(stops, settings.value)
  return portraitTint(color)
}

// Render and encode the full-scale portrait (up to 32 million pixels)
// outside the shell. Transfer only the two input bitmaps and the PNG.
export async function portraitImage(
  image: HTMLImageElement,
  colors: string[],
  mark: boolean,
  background: HTMLImageElement | undefined,
  signal: AbortSignal,
) {
  const [source, wallpaper] = await Promise.all([
    createImageBitmap(image),
    background ? createImageBitmap(background) : undefined,
  ])
  let worker: Worker | undefined
  let timer = 0
  let cancel: (() => void) | undefined
  try {
    signal.throwIfAborted()
    return await new Promise<Blob>((resolve, reject) => {
      cancel = () => reject(signal.reason)
      signal.addEventListener('abort', cancel, { once: true })
      timer = window.setTimeout(() => reject(Error('The portrait took too long to render.')), 30_000)
      worker = new Worker('./portrait-worker.js', { type: 'module' })
      const fail = () => reject(Error('Could not render the portrait.'))
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.onmessage = (event: MessageEvent<Blob | null>) =>
        event.data ? resolve(event.data) : fail()
      worker.postMessage(
        { source, wallpaper, colors, mark } satisfies PortraitInput,
        wallpaper ? [source, wallpaper] : [source],
      )
    })
  } finally {
    clearTimeout(timer)
    if (cancel) signal.removeEventListener('abort', cancel)
    worker?.terminate()
    source.close()
    wallpaper?.close()
  }
}
