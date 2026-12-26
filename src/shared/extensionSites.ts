import { getDomain } from 'tldts'
import type { ExtensionInfo } from './bridge'

export type ExtensionSiteGroup = {
  scope: 'all' | 'specific' | 'click' | 'other'
  domain: string
  subdomains: boolean
  requests: { item: ExtensionInfo; patterns: string[] }[]
}

// A list of declarations, not an access check. Hosts and content script
// matches can have different exclusions, paths and schemes. Keep the actual
// pattern next to its extension even when grouping related sites.
function declaration(pattern: string) {
  if (pattern === '<all_urls>') return { scope: 'all' } as const
  const match = /^(?:https?|\*):\/\/([^/]+)\//i.exec(pattern)
  if (!match) return { scope: 'other' } as const
  if (match[1] === '*') return { scope: 'all' } as const
  const wildcard = match[1].startsWith('*.')
  const host = wildcard ? match[1].slice(2) : match[1]
  if (!host || /[*\\@#?%\s]/.test(host)) return { scope: 'other' } as const
  const hostname = URL.parse('https://' + host)?.hostname
  if (!hostname) return { scope: 'other' } as const
  const domain = getDomain(hostname, { allowPrivateDomains: true }) || hostname
  return { scope: 'specific', hostname, domain, wildcard } as const
}

export function extensionSiteGroups(items: ExtensionInfo[], allSites: boolean, search = '') {
  const query = search.trim().toLowerCase()
  const lookup =
    query && !/[\s@*]/.test(query)
      ? URL.parse(query.includes('://') ? query : 'https://' + query)?.hostname
      : undefined
  const hostname =
    lookup && (lookup.includes('.') || lookup.startsWith('[') || lookup === 'localhost') ? lookup : ''
  const groups = new Map<string, ExtensionSiteGroup>()
  for (const item of items) {
    if (item.disabled) continue
    const nameMatches = !query || item.name.toLowerCase().includes(query)
    function add(scope: ExtensionSiteGroup['scope'], domain = '', wildcard = false, pattern?: string) {
      const key = scope + '/' + domain
      let group = groups.get(key)
      if (!group) {
        group = { scope, domain, subdomains: false, requests: [] }
        groups.set(key, group)
      }
      group.subdomains ||= wildcard
      // Iterate one extension at a time. Multiple patterns in a group
      // count as one extension without a linear search for each pattern.
      let entry = group.requests.at(-1)
      if (entry?.item !== item) {
        entry = { item, patterns: [] }
        group.requests.push(entry)
      }
      if (pattern) entry.patterns.push(pattern)
    }
    for (const pattern of new Set(item.hosts)) {
      const site = declaration(pattern)
      if (!nameMatches) {
        if (hostname && site.scope !== 'other') {
          if (
            site.scope === 'specific' &&
            hostname !== site.hostname &&
            !site.hostname.endsWith('.' + hostname) &&
            !(site.wildcard && hostname.endsWith('.' + site.hostname))
          )
            continue
        } else if (!pattern.toLowerCase().includes(query)) continue
      }
      if (site.scope === 'specific') {
        add(
          site.scope,
          allSites ? site.domain : '',
          site.wildcard && site.domain === site.hostname,
          pattern,
        )
      } else {
        add(site.scope, '', false, pattern)
      }
    }
    if (
      item.permissions?.includes('activeTab') &&
      (nameMatches || hostname || 'activetab'.includes(query))
    )
      add('click')
  }
  const order = ['all', 'specific', 'click', 'other']
  return [...groups.values()].sort(
    (a, b) => order.indexOf(a.scope) - order.indexOf(b.scope) || a.domain.localeCompare(b.domain),
  )
}
