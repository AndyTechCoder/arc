import { parse } from 'tldts'
import { webURL } from './webURL'

// Offer an origin the person actually visited. Don't infer a parent site
// (mail and calendar can be different apps) or present a page title, deep
// link, local address or sign-in service as a suggested Favorite.
export function historySite(address: string) {
  const page = webURL(address)
  if (!page || page.protocol !== 'https:' || page.port) return
  const host = page.hostname
  if (host.endsWith('.') || /^(accounts?|auth|id|identity|login|signin|sso)\./.test(host)) return
  const domain = parse(host, { allowPrivateDomains: true, extractHostname: false })
  if (!domain.isIcann || !domain.domain || domain.isPrivate || domain.isIp) return
  return { url: page.origin + '/', key: host.replace(/^www\./, '') }
}
