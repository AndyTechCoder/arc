import { noteImageSize } from '../../shared/noteImages'

// Only called with the file supplied by an explicit paste in the editor.
// Chromium provides clipboard images as PNGs. Re-encode just the pixels
// locally, without adding a Capture or giving the Note a filesystem path.
export async function clipboardPNG(file: File) {
  const sizeError = 'Choose a PNG under 1.5 MB and 12 megapixels.'
  if (file.type !== 'image/png' || file.size > 2 * 1024 * 1024) throw Error(sizeError)
  const original = new Uint8Array(await file.arrayBuffer()).toBase64()
  const shape = noteImageSize(original)
  if (!shape) throw Error(sizeError)
  const image = await createImageBitmap(file)
  try {
    if (image.width !== shape.width || image.height !== shape.height) throw Error(sizeError)
    const canvas = new OffscreenCanvas(image.width, image.height)
    canvas.getContext('2d')!.drawImage(image, 0, 0)
    const out = await canvas.convertToBlob({ type: 'image/png' })
    const png = new Uint8Array(await out.arrayBuffer()).toBase64()
    if (!noteImageSize(png)) throw Error(sizeError)
    return png
  } finally {
    image.close()
  }
}
