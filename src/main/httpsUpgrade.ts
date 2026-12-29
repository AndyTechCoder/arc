import { isIP } from 'node:net'
import { parse } from 'tldts'
import { localhostName, secureWebOrigin, webURL } from '../shared/urls'
import type { Profile } from '../shared/types'
import { publicAddress } from './publicPreview'

// Host syntax alone determines scope. Never perform a speculative
// connection or DNS lookup just to test whether a name is public.
function publicSite(hostname: string) {
  const name = hostname.replace(/\.$/, '')
  const literal = name.startsWith('[') ? name.slice(1, -1) : name
  if (isIP(literal)) return publicAddress(literal)
  const { domain, isIcann } = parse(name)
  return !!domain && !!isIcann
}

export function secureDestination(mode: Profile['httpsFirst'], address: string, method: string) {
  // A non-idempotent navigation cannot be safely resubmitted to a
  // different origin. Localhost is already a potentially trustworthy origin.
  if (!mode || method !== 'GET' || !address.startsWith('http:')) return
  const url = webURL(address)
  if (!url || secureWebOrigin(address) || localhostName(url.hostname)) return
  if (mode !== 'strict' && (mode !== 'balanced' || !publicSite(url.hostname))) return
  url.protocol = 'https:'
  return url.href
}
