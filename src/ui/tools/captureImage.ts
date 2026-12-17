import {
  portraitGeometry,
  portraitTint,
  sliderTint,
  coverCrop,
  scaleBox,
  type Box,
} from '../../shared/capture'
import type { Preferences } from '../../shared/types'
import { loadImage } from './easelDrawing'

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

export async function portraitImage(
  image: string,
  colors: string[],
  mark: boolean,
  wallpaper?: HTMLImageElement,
) {
  const source = await loadImage(image)
  const { w, h, ratio, margin, totalWidth, totalHeight } = portraitGeometry(
    source.naturalWidth,
    source.naturalHeight,
  )
  const output = canvas({ width: totalWidth, height: totalHeight })
  const ctx = output.getContext('2d')!
  ctx.scale(ratio, ratio)
  const width = totalWidth / ratio,
    height = totalHeight / ratio
  if (wallpaper) {
    const crop = coverCrop(wallpaper.naturalWidth, wallpaper.naturalHeight, width, height)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(wallpaper, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
  } else {
    const background = ctx.createLinearGradient(0, 0, width, width * 0.08749)
    colors.forEach((color, i) => background.addColorStop(i / Math.max(1, colors.length - 1), color))
    ctx.fillStyle = background
    ctx.fillRect(0, 0, width, height)
  }
  ctx.save()
  ctx.beginPath()
  ctx.roundRect(margin - 17, margin - 17, w + 34, h + 34, 18)
  ctx.fillStyle = '#ffffff80'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#ffffffe0'
  ctx.stroke()
  ctx.beginPath()
  ctx.roundRect(margin, margin, w, h, 10)
  ctx.clip()
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, margin, margin, w, h)
  ctx.restore()
  if (mark) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffffffcf'
    ctx.textBaseline = 'middle'
    ctx.font = '600 80px -apple-system, Inter, sans-serif'
    ctx.fillText('Captured with Arc Rebuilt', margin + w / 2, h + 1.5 * margin)
  }
  return output.toDataURL('image/png')
}
