import { cardImageSize, cardPrint, maxCardBytes } from '../../shared/cardDesign'

// Work only with the file selected in Account. Draw to a fresh surface
// before saving so its path, text chunks and embedded metadata stay out.
export async function loadCard(file: File) {
  const help = 'Choose a portrait PNG saved from Arc, up to 16 MB and 2160 × 3240 pixels.'
  if (!file.size || file.size > maxCardBytes) throw Error(help)
  const size = cardImageSize(new Uint8Array(await file.slice(0, 24).arrayBuffer()))
  if (!size) throw Error(help)
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error('This PNG could not be read.')
  })
  try {
    if (bitmap.width !== size.width || bitmap.height !== size.height) throw Error(help)
    const page = document.createElement('canvas')
    page.width = bitmap.width
    page.height = bitmap.height
    page.getContext('2d')!.drawImage(bitmap, 0, 0)
    const image = page.toDataURL('image/png')
    if (!cardPrint(image)) throw Error(help)
    return image
  } finally {
    bitmap.close()
  }
}
