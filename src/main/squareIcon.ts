import { nativeImage, type NativeImage } from 'electron'

// Center a trusted image without stretching a narrow mark to the full width.
export function squareIcon(icon: NativeImage, size: number) {
  if (icon.isEmpty() || !Number.isInteger(size) || size < 1 || size > 256) return
  const { width, height } = icon.getSize()
  const image = icon.resize(width > height ? { width: size } : { height: size })
  const { width: w, height: h } = image.getSize()
  if (!w || !h || w > size || h > size) return
  const data = image.toBitmap()
  const rgba = Buffer.alloc(size * size * 4)
  const x = Math.floor((size - w) / 2),
    y = Math.floor((size - h) / 2)
  for (let row = 0; row < h; row++)
    data.copy(rgba, ((row + y) * size + x) * 4, row * w * 4, (row + 1) * w * 4)
  return nativeImage.createFromBitmap(rgba, { width: size, height: size })
}
