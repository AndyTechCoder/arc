import { webURL } from '../../shared/webURL'
import { request } from '../store'

const inlineImage =
  /^data:image\/(?:svg\+xml|png|gif|x-icon|vnd\.microsoft\.icon|jpeg|webp|avif|bmp)(?:;charset=[a-z0-9._-]+)?(?:;base64)?,/i
function priority(url: string) {
  // Electron returns a sorted set of URLs without link order, MIME
  // declarations or sizes. Prefer a local image, then scalable artwork.
  if (inlineImage.test(url)) return 0
  const path = webURL(url)?.pathname
  if (!path) return 4
  if (/\.svg$/i.test(path)) return 1
  if (/\.ico$/i.test(path)) return 3
  return 2
}

// An image document cannot execute scripts or load external resources.
// Draw a snapshot in Chromium's sandbox. Only our own PNG is used in the
// interface, the visit log, extension events or a sidebar backup.
async function snapshot(src: string) {
  if (!inlineImage.test(src)) return
  const img = new Image()
  img.decoding = 'async'
  // Read the intrinsic dimensions before requesting a raster decode.
  await new Promise<void>((ready, fail) => {
    img.onload = () => ready()
    img.onerror = () => fail(new Error('Invalid site icon.'))
    img.src = src
  })
  const side = Math.max(img.naturalWidth, img.naturalHeight)
  if (!side || side > 4096) return
  await img.decode()
  const edge = /^data:image\/svg\+xml/i.test(src) ? 48 : Math.min(48, side)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = edge
  const pen = canvas.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  const scale = edge / side
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))
  pen.drawImage(img, (edge - w) / 2, (edge - h) / 2, w, h)
  return canvas.toDataURL('image/png')
}

export async function pageIcon(id: number, candidates: string[], current: () => boolean) {
  const sources = candidates
    .slice(0, 32)
    .filter((url) => url.length <= 1024 * 1024)
    .map((url) => ({ url, rank: priority(url) }))
    .filter((item) => item.rank < 4)
    .sort((a, b) => a.rank - b.rank)
  for (const { url, rank } of sources.slice(0, 3)) {
    if (!current()) return
    try {
      const src = rank === 0 ? url : await request('favicon', { id, url })
      if (!current()) return
      const png = src && (await snapshot(src))
      if (png) return current() ? png : undefined
    } catch {
      // A broken candidate should not suppress the next declared icon.
    }
  }
  return undefined
}
