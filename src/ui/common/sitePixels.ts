export async function sitePixels(png: string) {
  // Native page icons are 32 px PNGs. Some Arc imports are larger.
  if (!png.startsWith('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg')) return
  const header = atob(png.slice(22, 54))
  const size = new DataView(Uint8Array.from(header, (c) => c.charCodeAt(0)).buffer)
  if (size.getUint32(16) > 512 || size.getUint32(20) > 512) return
  const image = new Image()
  image.src = png
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 32
  const context = canvas.getContext('2d')
  if (!context) return
  context.drawImage(image, 0, 0, 32, 32)
  return context.getImageData(0, 0, 32, 32).data
}
