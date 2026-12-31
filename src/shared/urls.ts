import { appAddress, invalidWebPort } from './appLinks'
import { engineRow } from './engines'
import { webURL } from './webURL'
import { internationalHost, nonASCII, searchText } from './searchTerms'
import { fileHint, localFile } from './localFile'
import { optionsId, extensionDocumentId, packageId } from './extensionOptions'
import { webUIEntry } from './webUI'
import { getDomain } from 'tldts'
import type {
  ArchiveEntry,
  ArchiveFolder,
  Bookmark,
  Profile,
  Route,
  SiteSearch,
  Workspace,
} from './types'

export { ENGINES } from './engines'

// A source view is a browser document, never a site origin. Keep the
// outer scheme when saving a tab, including across restart. Do not let it
// widen the web-only boundary for shares, extensions, files or permissions.
export function sourceURL(input: string) {
  if (!/^view-source:https?:\/\/[^/]/i.test(input) || /[\p{Cc}\p{Bidi_Control}\\]/u.test(input))
    return null
  const page = webURL(input.slice('view-source:'.length))
  return page ? new URL('view-source:' + page.href) : null
}

// Literal documents accepted by both the Command Bar and Arc sidebar import.
// Reopening a blank tab creates a fresh document. A fragment or query can
// identify a transient opener-owned page, so never accept one as a blank.
export function addressDocumentURL(input: string) {
  if (/^about:blank$/i.test(input)) return new URL('about:blank')
  return webURL(input) ?? sourceURL(input)
}

export function documentURL(input: string) {
  // An ordinary window.open() can start synchronously with a blank
  // document, then receive content or a destination from its opener.
  if (input === 'about:blank' || extensionDocumentId(input)) return new URL(input)
  return webURL(input) ?? sourceURL(input) ?? (localFile(input) ? URL.parse(input) : null)
}

export { webURL }

export const SHARE_PREFIX = 'arc://share/#'
export const BOOST_SHARE_PREFIX = 'arc://share/boost/#'
export function isBoostShareURL(url: string) {
  return (
    url.startsWith(BOOST_SHARE_PREFIX) &&
    url.length <= 65536 &&
    /^[A-Za-z0-9_-]+$/.test(url.slice(BOOST_SHARE_PREFIX.length))
  )
}
export function isShareURL(url: string) {
  return (
    isBoostShareURL(url) ||
    (url.startsWith(SHARE_PREFIX) &&
      url.length <= 65536 &&
      /^[A-Za-z0-9_-]+$/.test(url.slice(SHARE_PREFIX.length)))
  )
}

export function internalURL(url: string) {
  if (isShareURL(url) || webUIEntry(url) !== undefined) return true
  return /^arc:\/\/(?:welcome|basics|newtab|tasks|downloads|archive|boosts|shortcuts|(?:note|easel|file)\/[\da-f-]+)\/?$/i.test(
    url,
  )
}

export function hostOf(url: string): string {
  return webURL(url)?.hostname.replace(/^www\./i, '') ?? ''
}

// Input is a URL's canonical hostname. Recognizing local navigation
// here has no bearing on the permissions granted to a web origin.
export function localhostName(hostname: string) {
  return /(^|\.)localhost\.?$/.test(hostname)
}

export function secureWebOrigin(address: string) {
  const url = webURL(address)
  if (!url) return
  if (
    url.protocol === 'https:' ||
    url.hostname === 'localhost' ||
    url.hostname.endsWith('.localhost') ||
    url.hostname === '[::1]' ||
    /^127(?:\.\d{1,3}){3}$/.test(url.hostname)
  )
    return url.origin
  return undefined
}

export function displayURL(url: string) {
  const file = localFile(url)
  if (file) return file.title
  if (packageId(url)) return 'Extension page'
  if (optionsId(url)) return 'Extension options'
  if (isBoostShareURL(url)) return 'Shared Boost'
  if (isShareURL(url)) return 'Shared Links'
  if (url.startsWith('arc://')) return url.replace(/\/$/, '')
  const parsed = webURL(url)
  if (!parsed) return url
  return parsed.host.replace(/^www\./, '')
}

export function sameSite(a: string, b: string) {
  const hostA = hostOf(a)
  const hostB = hostOf(b)
  if (!hostA || !hostB) return false
  const base = (host: string) => getDomain(host, { allowPrivateDomains: true }) ?? host
  return base(hostA) === base(hostB)
}

const reservedScheme =
  /^(?:javascript|vbscript|file|arc-file|data|blob|chrome|chrome-extension|chrome-untrusted|arc|about|view-source|devtools|https?):/i

// An intranet label can also be a perfectly ordinary search. These are
// probes for a previous visit, never an instruction to contact the host.
// Retain only the scheme from History. Build the full destination from
// visible input so a past path, fragment or query cannot be replayed.
export function deviceCandidates(value: string) {
  if (!value || value.length > 8192 || /[\s\\\p{Cc}]/u.test(value) || reservedScheme.test(value))
    return []
  const authority = value.split(/[/?#]/, 1)[0].replace(/[。．｡]/g, '.')
  if (!/^[\p{L}\p{M}\d_.-]+(?::\d+)?$/u.test(authority)) return []
  const secure = webURL('https://' + value)
  if (!secure) return []
  const host = secure.hostname.replace(/\.$/, '')
  if (!host || host.startsWith('.') || host.includes('..') || !/[a-z_]/.test(host)) return []
  const port = /:\d+$/.test(authority)
  if (host.includes('.') && !host.endsWith('.local') && !(port && host.endsWith('.lan'))) return []
  if (localhostName(host)) return []
  if (host.includes('.') || port) return [secure]
  const plain = webURL('http://' + value)
  return plain ? [secure, plain] : []
}

// Classify before constructing a search. A bare port is not a scheme, and
// pasted script/data URLs must never execute in either the shell or the guest.
export function asAddress(input: string): string | null {
  const value = input.trim()
  if (!value || /[\u0000-\u001f\u007f]/.test(value)) return null
  if (isShareURL(value)) return value
  const page = webUIEntry(value.replace(/^chrome:\/\//i, 'arc://'))
  if (page) return page.url
  if (internalURL(value)) return value.toLowerCase().replace(/\/$/, '')
  const absolute = addressDocumentURL(value)
  if (absolute) return absolute.href
  if (reservedScheme.test(value) || appAddress(value)) return null
  const [rawHost] = value.split(/[/?#]/, 1)
  if (!rawHost || /[\s@\\]/.test(rawHost)) return null
  // IDNA recognizes three other full stops. Use the same boundaries
  // before deciding whether input may be sent to a search provider.
  const authority = rawHost.replace(/[。．｡]/g, '.')
  // IPv6 literals may end in dotted decimal. Let URL validate the
  // literal and normalize it just as it does for an explicit scheme.
  const device =
    /^(?:(?:\d{1,3}\.){3}\d{1,3}\.?|\[[0-9a-f:.]+\])(?::\d+)?$|^[\p{L}\p{M}\d_-]+:\d+$/iu.test(authority)
  const parsed = webURL((device ? 'http://' : 'https://') + value)
  if (!parsed || parsed.hostname.startsWith('.') || parsed.hostname.includes('..')) return null
  if (!device) {
    // Match the canonical hostname, including IDNA labels and a DNS root
    // dot. Reparse the original so an explicit :443 survives the change.
    if (
      localhostName(parsed.hostname) ||
      /\.local\.?$/.test(parsed.hostname) ||
      (/\.lan\.?$/.test(parsed.hostname) && /:\d+$/.test(authority))
    )
      return webURL('http://' + value)?.href ?? null
    if (!/\.[\p{L}\p{M}\d-]{2,}\.?(?::\d+)?$/u.test(authority)) return null
  }
  // Blink expands a single numeric label into an IPv4 address. A time
  // like 9:30 is a search, even though the URL parser accepts 0.0.0.9:30.
  if (/^\d+:\d+$/.test(value) && parsed.hostname.startsWith('0.')) return null
  return parsed.href
}

export const SEARCH_TEMPLATE_LIMIT = 4096

// A keyword without a term slot opens one ordinary web address. It
// cannot be chosen as a search engine or receive text after the keyword.
export function fixedAddress(template: string) {
  if (
    template.length > SEARCH_TEMPLATE_LIMIT ||
    template.includes('%s') ||
    /[{}\p{Cc}\p{Bidi_Control}\\]/u.test(template)
  )
    return
  return webURL(template)?.href
}

// A default must keep the recipient fixed as the user types. A keyword
// with %s in the hostname may still be used by invoking it explicitly.
export function searchOrigin(template: string) {
  if (
    !template.includes('%s') ||
    template.length > SEARCH_TEMPLATE_LIMIT ||
    /[\p{Cc}\p{Bidi_Control}\\]/u.test(template)
  )
    return
  const url = webURL(template.replaceAll('%s', 'arcquery'))
  if (!url || url.origin !== webURL(template.replaceAll('%s', 'arctest'))?.origin) return
  return url.origin
}

export function searchProvider(profile: Profile) {
  if (profile.extensionSearch) {
    const { id, name, template } = profile.extensionSearch
    if (
      !/^[a-p]{32}$/.test(id) ||
      typeof template !== 'string' ||
      !searchOrigin(template)?.startsWith('https://')
    )
      return
    return { name, template, site: 'extension:' + id }
  }
  if (profile.defaultSearchId !== undefined) {
    const site = profile.searches.find((s) => s.id === profile.defaultSearchId)
    if (!site || site.inactive || !searchOrigin(site.template)) return
    return { name: site.name, template: site.template, site: site.id }
  }
  const row = engineRow(profile, profile.engine)
  if (!row) return
  return { name: row.name, template: row.template, site: undefined }
}

// A path may take several segments (for example owner/repository). Escape
// query values independently even when the template repeats the same term.
// Keep delimiters encoded in the authority and don't interpret typed escapes.
export function expandSearch(template: string, query: string) {
  const component = encodeURIComponent(query.toWellFormed())
  const authority = /^https?:\/\/[^/?#\\]+/i.exec(template)?.[0]
  if (!authority || !template.includes('%s')) return null
  const stop = template.search(/[?#]/)
  let path: string | undefined
  return webURL(
    template.replaceAll('%s', (_, index: number) => {
      if (index < authority.length || (stop >= 0 && index > stop)) return component
      // Chromium's EscapePath also leaves $ & + , / ; = @ intact.
      path ??= component.replace(/%(?:24|26|2B|2C|2F|3B|3D|40)/g, decodeURIComponent)
      return path
    }),
  )
}

export function searchURL(query: string, profile: Profile, site?: SiteSearch) {
  if (site?.inactive) return null
  const provider = site ?? searchProvider(profile)
  if (!provider) return null
  const url = expandSearch(provider.template, query)
  if (
    !url ||
    (!site &&
      (profile.extensionSearch || profile.defaultSearchId !== undefined) &&
      url.origin !== searchOrigin(provider.template))
  )
    return null
  return url.href
}

export function navigateTo(text: string, profile: Profile, site?: SiteSearch) {
  const query = text.trim()
  if (!query || fileHint(query)) return null
  if (/^arc:\/\/share\//i.test(query)) return isShareURL(query) ? query : null
  if (!site) {
    const address = asAddress(query)
    if (address) return address
    if (reservedScheme.test(query) || appAddress(query) || invalidWebPort(query)) return null
  }
  return searchURL(query, profile, site)
}

const tracking =
  /^(?:utm_[a-z_]+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid|igsh|twclid|srsltid|_hsenc|_hsmi|vero_id|yclid|gbraid|wbraid|ref_src|ref_url)$/i
export function cleanURL(input: string) {
  const url = webURL(input)
  if (!url?.search) return input
  const stripShareId = /^(?:youtu\.be|(?:www\.)?youtube\.com|open\.spotify\.com)$/.test(url.hostname)
  const keep: string[] = []
  for (const pair of url.search.slice(1).split('&')) {
    // All recognized keys are ASCII. Decode those escapes once for
    // comparison only. Leave malformed escapes and every value intact.
    const key = pair.split('=', 1)[0].replace(/%[0-7][\da-f]/gi, decodeURIComponent)
    if (/^(?:x-amz-signature|signature|sig|x-goog-signature)$/i.test(key)) return input
    if (!tracking.test(key) && !(stripShareId && key === 'si')) keep.push(pair)
  }
  // An initial '?' can be part of the first remaining key.
  const query = keep.join('&')
  url.search = query ? '?' + query : ''
  return url.href
}

export function markdownLink(item: Bookmark) {
  const title = (item.title || displayURL(item.url)).replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&')
  // Re-encoding literal parentheses changes some signed links. Delimit
  // the destination instead, including when a parenthesis is unmatched.
  const url = cleanURL(item.url)
  return '[' + title + '](' + (/[()]/.test(url) ? '<' + url + '>' : url) + ')'
}

// Chromium serializes incoming international domains as ASCII and paths
// as UTF-8 bytes. Compare readable route text without decoding escaped
// separators, changing the requested URL or expanding an ASCII rule.
function routeText(text: string) {
  return searchText(
    text.replace(/(?:%[8-f][\da-f])+/gi, (bytes) => {
      try {
        return decodeURIComponent(bytes)
      } catch {
        return bytes
      }
    }),
  )
}

function matchRoute(url: string, rules: Route[]) {
  const parsed = webURL(url)
  if (!parsed) return
  const normalize = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
  const path = (s: string) => s.split(/[?#]/)[0].replace(/\/+$/, '')
  const href = normalize(parsed.href)
  let alias: string | undefined
  let readable: string | undefined
  let withAlias: string | undefined
  return rules.find(({ pattern, match }) => {
    let needle = normalize(pattern)
    if (!needle) return false
    let address = href
    let host = parsed.hostname
    if (nonASCII.test(needle)) {
      alias ??= internationalHost(parsed.href)
      readable ??= routeText(href)
      if (alias && !needle.includes('xn--')) {
        host = alias
        withAlias ??= alias + readable.slice(parsed.hostname.replace(/^www\./, '').length)
        address = withAlias
      } else address = readable
      needle = routeText(needle)
    }
    switch (match) {
      case 'equals':
        return path(address) === path(needle)
      case 'host':
        return host === needle || host.endsWith('.' + needle)
      case 'startsWith':
        return address.startsWith(needle)
      case 'endsWith':
        return address.endsWith(needle)
      case 'contains':
        return address.includes(needle)
    }
  })
}

export function routeFor(url: string, rules: Route[]): Route['target'] | undefined {
  const match = matchRoute(url, rules)
  return match?.inLittleArc ? 'little' : match?.target
}

// Do not open the link in an unrelated session if a bound target is missing.
export function linkDestination(
  data: Workspace,
  url: string,
  external = false,
  recent = data.lastSpaceId,
) {
  const { routes, littleArc, defaultSpace, defaultLittleSpace, defaultRouteProfile } = data.settings
  const match = matchRoute(url, routes)
  if (!match && !external) return
  const profileId = match ? match.profileId : defaultRouteProfile
  if (profileId !== undefined) {
    if (!data.profiles.some((p) => p.id === profileId)) return null
    if (match ? match.target === 'little' : littleArc) return { target: 'little', profileId }
    const owned = data.spaces.filter((s) => s.profileId === profileId)
    const space =
      owned.find((s) => s.id === recent) ?? owned.find((s) => s.id === data.lastSpaceId) ?? owned[0]
    return space ? { target: space.id } : null
  }
  const scope = match
    ? match.inLittleArc
      ? match.target
      : undefined
    : littleArc
      ? defaultLittleSpace
      : undefined
  if (scope !== undefined) {
    const space = data.spaces.find((s) => s.id === scope)
    return space && data.profiles.some((p) => p.id === space.profileId)
      ? { target: 'little', profileId: space.profileId }
      : null
  }
  return { target: match?.target ?? (littleArc ? 'little' : (defaultSpace ?? 'current')) }
}

// A direct return to Little Arc is available only for one web page
// originally associated with a Little Arc window.
export function littleArchivePage(entry: ArchiveEntry | ArchiveFolder) {
  return (
    'tab' in entry &&
    entry.reason === 'little' &&
    entry.tab.pages.length === 1 &&
    !!webURL(entry.tab.pages[0].url)
  )
}

// Restoring a page can revive a local back stack. Only honor a Little
// Arc route in the original Profile, otherwise restore the regular tab.
export function restoreInLittle(data: Workspace, url: string, profileId: string) {
  const route = linkDestination(data, url)
  return route?.target === 'little' && (!route.profileId || route.profileId === profileId)
}

// An internal open has an existing window. It can switch to a named
// Space, but the external-link default must never pull it out of that
// window. A matching Most Recent Space or Little Arc ends the search.
export function routedSpace(data: Workspace, url: string, recent = data.lastSpaceId) {
  const id = linkDestination(data, url, false, recent)?.target
  if (!id || id === 'current' || id === 'little') return
  return data.spaces.find((space) => space.id === id)
}
