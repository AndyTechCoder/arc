import { webURL } from './webURL'

export const DESCRIPTION_LIMIT = 48 * 1024
export const DESCRIPTION_TYPE = 'application/opensearchdescription+xml'

// Do not infer templates from form fields or send the page's address
// in a referrer. A homepage can offer only its own HTTPS shortcut.
export function searchHomepage(address: string) {
  const page = webURL(address)
  if (!page || page.protocol !== 'https:' || page.pathname !== '/' || page.port) return
  const keyword = page.hostname.replace(/^www\./, '')
  if (
    keyword.length > 80 ||
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]*$/.test(keyword) ||
    /\.(?:local|localhost|lan|internal|home|home\.arpa|onion)$/.test(keyword)
  )
    return
  return { origin: page.origin, keyword }
}

export function descriptionURL(origin: string, href: unknown) {
  if (typeof href !== 'string' || href.length > 2048 || /[?#\s\\\p{Cc}\p{Cf}]/u.test(href)) return
  const url = webURL(href)
  if (url?.origin !== origin || url.protocol !== 'https:' || url.pathname === '/') return
  return url.href
}
