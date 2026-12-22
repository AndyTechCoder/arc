import type { Page, Profile } from './types'
import { webURL } from './urls'

// Developer Mode is a display preference, independent of site permissions.
// It follows an exact hostname across schemes and ports within a Profile.
export function developerMode(
  profile: Pick<Profile, 'developerHosts' | 'sites'>,
  page: Pick<Page, 'url' | 'developer'>,
  local: boolean,
) {
  const url = webURL(page.url)
  if (!url) return false
  const host = url.hostname
  const hosts = profile.developerHosts
  if (hosts && Object.hasOwn(hosts, host) && typeof hosts[host] === 'boolean') return hosts[host]
  // Earlier versions stored single-origin choices and wrote imported Arc
  // hosts to both ordinary HTTP and HTTPS origins. Respect exact choices
  // first until the user next changes the switch for this host.
  return (
    profile.sites[url.origin]?.developer ??
    profile.sites['https://' + host]?.developer ??
    profile.sites['http://' + host]?.developer ??
    page.developer ??
    (local && (host === 'localhost' || host.endsWith('.localhost') || host === '127.0.0.1'))
  )
}
