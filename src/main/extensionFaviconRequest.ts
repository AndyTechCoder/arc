import type { OnBeforeRequestListenerDetails } from 'electron'
import { webURL } from '../shared/webURL'

type Input = Pick<OnBeforeRequestListenerDetails, 'url' | 'method' | 'resourceType' | 'initiatorOrigin'>

// Only the extension's own documents may ask. An extension ID in a URL,
// a Referer header or a web-accessible resource declaration isn't authority.
export function faviconRequest({ url, method, resourceType, initiatorOrigin }: Input) {
  if (method !== 'GET' || (resourceType !== 'image' && resourceType !== 'xhr') || url.length > 32768)
    return
  const path = URL.parse(url)
  if (
    !path ||
    path.protocol !== 'chrome-extension:' ||
    !/^[a-p]{32}$/.test(path.host) ||
    !['/_favicon/', '/_favicon'].includes(path.pathname) ||
    path.username ||
    path.password ||
    initiatorOrigin !== 'chrome-extension://' + path.host
  )
    return
  const params = path.searchParams
  if (
    params.getAll('pageUrl').length !== 1 ||
    params.getAll('size').length > 1 ||
    params.getAll('fallbackToHost').length > 1
  )
    return
  const page = webURL(params.get('pageUrl')!)
  const size = params.get('size') ?? '16'
  const fallback = params.get('fallbackToHost') ?? '0'
  if (
    !page ||
    page.href.length > 8192 ||
    !/^\d{1,3}$/.test(size) ||
    Number(size) < 1 ||
    Number(size) > 256 ||
    !['0', '1'].includes(fallback)
  )
    return
  // Only a lookup in this Profile. Never use iconUrl or allowGoogleServerFallback.
  return {
    id: path.host,
    origin: initiatorOrigin,
    page: page.href,
    fallback: fallback === '1' ? page.origin : undefined,
    size: Number(size),
  }
}
