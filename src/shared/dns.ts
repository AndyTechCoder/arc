export type ResolverChoice = { mode: 'off' | 'automatic' } | { mode: 'secure'; endpoint: string }

// The templates follow Chromium's public DoH provider list. No provider is
// contacted by the chooser or installed by default.
export const dnsProviders = [
  {
    id: 'cloudflare',
    name: 'Cloudflare (1.1.1.1)',
    endpoint: 'https://chrome.cloudflare-dns.com/dns-query',
    privacy: 'https://developers.cloudflare.com/1.1.1.1/privacy/public-dns-resolver/',
  },
  {
    id: 'google',
    name: 'Google (Public DNS)',
    endpoint: 'https://dns.google/dns-query{?dns}',
    privacy: 'https://developers.google.com/speed/public-dns/privacy',
  },
  {
    id: 'opendns',
    name: 'OpenDNS',
    endpoint: 'https://doh.opendns.com/dns-query{?dns}',
    privacy: 'https://www.cisco.com/c/en/us/about/legal/privacy-full.html',
  },
  {
    id: 'cleanbrowsing',
    name: 'CleanBrowsing (Family Filter)',
    endpoint: 'https://doh.cleanbrowsing.org/doh/family-filter{?dns}',
    privacy: 'https://cleanbrowsing.org/privacy',
  },
] as const

// Only these identifiers can cross from an Arc data folder to a switch receipt.
// Keep the provider list in this build authoritative, including its URL templates.
export type DNSReview = (typeof dnsProviders)[number]['id'] | 'custom' | 'off' | 'automatic'

export function providerID(template: unknown): DNSReview {
  return dnsProviders.find((p) => p.endpoint === template)?.id ?? 'custom'
}

// A plain HTTPS endpoint uses POST. Preserve the optional RFC 8484 GET
// template literally. URL would otherwise percent-escape its braces.
export function dnsEndpoint(value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length > 2048 ||
    /[\s\u0000-\u001f\u007f\\#]/.test(value) ||
    !/^https:\/\/[^/?@]+(?:[/?]|$)/i.test(value)
  )
    return
  const template = /\{[?&]dns\}$/.exec(value)?.[0] ?? ''
  const base = value.slice(0, value.length - template.length)
  if (
    /[{}]/.test(base) ||
    /%(?![0-9a-f]{2})/i.test(base) ||
    (template && base.includes('?') !== (template === '{&dns}'))
  )
    return
  const url = URL.parse(base)
  if (
    !url ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.port === '0' ||
    url.protocol !== 'https:'
  )
    return
  if (
    !url.hostname.startsWith('[') &&
    url.hostname
      .replace(/\.$/, '')
      .split('.')
      .some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  )
    return
  return url.href + template
}

export function resolverChoice(input: unknown): ResolverChoice | undefined {
  if (!input || typeof input !== 'object' || !('mode' in input)) return
  if (input.mode === 'off' || input.mode === 'automatic') return { mode: input.mode }
  if (input.mode === 'secure' && 'endpoint' in input) {
    const endpoint = dnsEndpoint(input.endpoint)
    if (endpoint) return { mode: 'secure', endpoint }
  }
  return undefined
}

export function resolverOptions(choice: ResolverChoice) {
  return {
    secureDnsMode: choice.mode,
    secureDnsServers: choice.mode === 'secure' ? [choice.endpoint] : [],
    ...(choice.mode === 'secure' ? { enableBuiltInResolver: true } : {}),
  }
}
