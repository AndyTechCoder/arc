import { coverCrop, portraitGeometry } from '../../shared/capture'
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'

export interface PortraitInput {
  source: ImageBitmap
  wallpaper?: ImageBitmap
  colors: string[]
  mark: boolean
}

async function render({ source, colors, mark, wallpaper }: PortraitInput) {
  const { w, h, ratio, margin, totalWidth, totalHeight } = portraitGeometry(source.width, source.height)
  const output = new OffscreenCanvas(totalWidth, totalHeight)
  const ctx = output.getContext('2d')!
  ctx.scale(ratio, ratio)
  const width = totalWidth / ratio,
    height = totalHeight / ratio
  if (wallpaper) {
    const crop = coverCrop(wallpaper.width, wallpaper.height, width, height)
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
    // Workers don't inherit the renderer's @font-face rules.
    const font = new FontFace('Inter', 'url("' + inter + '")', { weight: '100 900' })
    try {
      const scope = self as unknown as { fonts: FontFaceSet }
      scope.fonts.add(await font.load())
    } catch {
      // The system font remains available on machines without Inter.
    }
    ctx.textAlign = 'center'
    ctx.fillStyle = '#ffffffcf'
    ctx.textBaseline = 'middle'
    ctx.font = '600 80px -apple-system, Inter, sans-serif'
    ctx.fillText('Captured with Arc Rebuilt', margin + w / 2, h + 1.5 * margin)
  }
  return output.convertToBlob({ type: 'image/png' })
}

self.onmessage = (event: MessageEvent<PortraitInput>) => {
  void render(event.data).then(
    (image) => self.postMessage(image),
    () => self.postMessage(null),
  )
}
