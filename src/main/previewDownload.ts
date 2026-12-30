import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import type { Requests } from '../shared/bridge'
import { imageDownload } from '../shared/downloads'
import type { WindowContext } from './windows'
import { archiveVersion } from './archiveResources'
import { appKit } from './appKit'
import { checkDownload, downloadIcon } from './downloads'
import { matchesFormat } from './mediaIndex'
import { openMedia } from './openMedia'

const limit = 24 * 1024 * 1024

// The Downloads list can be used without access to any Media folders.
// A click authorizes exactly the downloaded image in this window's store.
async function image(
  ctx: WindowContext,
  { id, profileId, open: external }: Requests['previewDownload'][0],
  small = false,
) {
  const item = ctx.library.download(id)
  const mime = item && imageDownload(item)
  if (!item || !item.fileVersion || !mime || item.profileId !== profileId) return
  const allowed = async () => {
    const stat = await checkDownload(ctx, item)
    if (stat.mode & 0o111n || item.fileVersion !== archiveVersion(stat)) throw Error('File changed.')
  }
  await allowed()
  const file = await open(item.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const current = async () => {
      const now = await file.stat({ bigint: true })
      if (
        !now.isFile() ||
        now.nlink !== 1n ||
        now.mode & 0o111n ||
        archiveVersion(now) !== item.fileVersion
      )
        throw Error('This image changed or moved.')
      return Number(now.size)
    }
    const size = await current()
    const signature = Buffer.alloc(12)
    if ((await file.read(signature, 0, 12, 0)).bytesRead !== 12 || !matchesFormat(signature, mime))
      return
    if (external === true) {
      await allowed()
      await openMedia(item.path)
      return
    }
    if (small || size > limit || mime === 'image/heif' || mime === 'image/heic') {
      const bytes = await appKit?.imagePreview(file.fd, small ? 96 : 2560)
      await current()
      await allowed()
      if (bytes?.length && bytes.length <= limit)
        return { mime: 'image/png', data: new Uint8Array(bytes) }
      if (small || size > limit) return
    }
    // Preserve animation and color information on files Chromium can
    // display directly. Never read past the length we just verified.
    const data = new Uint8Array(size)
    for (let offset = 0; offset < size;) {
      const { bytesRead } = await file.read(data, offset, size - offset, offset)
      if (!bytesRead) throw Error('Could not read the image.')
      offset += bytesRead
    }
    await current()
    await allowed()
    return { mime, data }
  } finally {
    await file.close()
  }
}

export function previewDownload(ctx: WindowContext, input: Requests['previewDownload'][0]) {
  return image(ctx, input)
}

export async function libraryDownloadIcon(ctx: WindowContext, id: string) {
  const item = appKit && ctx.library.download(id)
  if (item && imageDownload(item)) {
    const preview = await image(ctx, { id, profileId: item.profileId }, true).catch(() => undefined)
    if (preview)
      return {
        kind: 'Image',
        image: 'data:image/png;base64,' + Buffer.from(preview.data).toString('base64'),
      }
  }
  return downloadIcon(ctx, id)
}
