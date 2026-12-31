import { nativeImage, nativeTheme, type OnBeforeRequestListenerDetails, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import { bookmarkPNG } from '../shared/bookmarks'
import { pngPrefix } from '../shared/noteImages'
import dark from '../../assets/webui/default-favicon-dark.png'
import dark32 from '../../assets/webui/default-favicon-dark@2x.png'
import dark64 from '../../assets/webui/default-favicon-dark-64.png'
import light from '../../assets/webui/default-favicon.png'
import light32 from '../../assets/webui/default-favicon@2x.png'
import light64 from '../../assets/webui/default-favicon-64.png'
import { staticPNG } from './arcSwitch/notePNG'
import { faviconRequest } from './extensionFaviconRequest'
import { trackExtensionPermission } from './extensionPermissions'
import { squareIcon } from './squareIcon'
import type { LibraryDB } from './storage'

type Lookup = NonNullable<ReturnType<typeof faviconRequest>>
type Ticket = Lookup & { current: () => boolean }

function icon(library: LibraryDB, profile: string, { page, size, fallback }: Lookup) {
  const saved =
    library.cachedPageIcon(profile, page) ?? (fallback && library.originIcon(profile, fallback))
  const png = bookmarkPNG(saved) && staticPNG(saved.slice(pngPrefix.length))
  if (png) {
    const image = nativeImage.createFromBuffer(Buffer.from(png, 'base64'))
    const square = squareIcon(image, size)
    if (square) return square.toPNG()
  }
  const sources = nativeTheme.shouldUseDarkColors ? [dark, dark32, dark64] : [light, light32, light64]
  return Buffer.from(sources[size >= 64 ? 2 : size >= 32 ? 1 : 0], 'base64')
}

// Electron accepts /_favicon/ requests but never supplies a response.
// Redirect once to an opaque, short-lived URL inside this same partition.
// The query and the site icon never go to a network or another Profile.
export function extensionFavicons(ses: Session, library: LibraryDB, profile: string) {
  const pending = new Map<string, Ticket>()
  const grants = trackExtensionPermission(ses, 'favicon')
  ses.protocol.handle('arc-favicon', (req) => {
    const item = pending.get(req.url)
    pending.delete(req.url)
    if (!item || req.method !== 'GET' || !item.current()) return new Response(null, { status: 404 })
    return new Response(new Uint8Array(icon(library, profile, item)), {
      headers: {
        'Content-Type': 'image/png',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': item.origin,
      },
    })
  })
  return (req: OnBeforeRequestListenerDetails) => {
    const query = faviconRequest(req)
    if (!query || pending.size >= 512) return
    const ext = ses.extensions.getExtension(query.id)
    if (!ext || ext.manifest.manifest_version !== 3 || !grants.permitted(ext)) return
    const { current } = grants.access(ext)
    const token = 'arc-favicon://local/' + randomUUID()
    pending.set(token, { ...query, current })
    setTimeout(() => pending.delete(token), 3000).unref()
    return token
  }
}
