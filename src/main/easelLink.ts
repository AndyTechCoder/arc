import { net } from 'electron'
import type { WindowContext } from './windows'
import type { Requests } from '../shared/bridge'
import { webURL } from '../shared/urls'
import { linkMetadata, limitedBody, type CardImage, type CardPreview } from '../shared/linkMetadata'

const imageTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
])
function mediaType(response: Response) {
  return response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() ?? ''
}

// Preview only a newly inserted web link. Existing documents and imports
// never schedule network requests. Do not use the signed-in Profile here.
export async function easelLink(
  ctx: WindowContext,
  { doc, id }: Requests['easelLink'][0],
): Promise<CardPreview> {
  const board = ctx.store.data.docs[doc]
  if (ctx.options.mode !== 'browser' || board?.type !== 'easel') return {}
  const item = board.objects.find((o) => o.id === id)
  if (item?.kind !== 'link' || !item.href || item.href.length > 8192) return {}
  const address = webURL(item.href)
  if (!address) return {}
  address.hash = ''
  const signal = AbortSignal.timeout(7500)
  const stillHere = () => {
    const latest = ctx.store.data.docs[doc]
    return (
      !ctx.window.isDestroyed() &&
      latest?.type === 'easel' &&
      latest.objects.some((o) => o.id === id && o.href === item.href)
    )
  }
  const get = (url: string, accept: string) =>
    net.fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal,
      headers: { Accept: accept },
    })
  const picture = async (url: string | undefined, max: number): Promise<CardImage | undefined> => {
    if (!url || !stillHere()) return
    const res = await get(url, Array.from(imageTypes).join(','))
    const type = mediaType(res)
    if (!res.ok || !imageTypes.has(type)) {
      void res.body?.cancel().catch(() => {})
      return
    }
    const data = await limitedBody(res, max)
    return data ? { data, type } : undefined
  }
  try {
    const page = await get(address.href, 'text/html, application/xhtml+xml')
    if (!page.ok || !['text/html', 'application/xhtml+xml'].includes(mediaType(page))) {
      void page.body?.cancel().catch(() => {})
      return {}
    }
    const head = await limitedBody(page, 768 * 1024, true)
    if (!head || !stillHere()) return {}
    const meta = linkMetadata(address, new TextDecoder().decode(head))
    const [image, favicon] = await Promise.all([
      picture(meta.image, 4_000_000).catch(() => undefined),
      picture(meta.favicon, 400_000).catch(() => undefined),
    ])
    return stillHere() ? { title: meta.title, description: meta.description, image, favicon } : {}
  } catch {
    return {}
  }
}
