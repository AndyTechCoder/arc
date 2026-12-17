import { BlockList, isIP } from 'node:net'
import https from 'node:https'
import { Readable } from 'node:stream'
import { parse } from 'tldts'
import type { Session } from 'electron'
import { webURL } from '../shared/urls'
import { limitedBody } from '../shared/linkMetadata'

// Hovers are speculative. Only public DNS names and globally routable
// destinations are eligible, including every redirect and image.
const restricted = new BlockList()
for (const [host, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  restricted.addSubnet(host, bits)
const globalIPv6 = new BlockList()
globalIPv6.addSubnet('2000::', 3, 'ipv6')
for (const [host, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  restricted.addSubnet(host, bits, 'ipv6')

export function publicAddress(host: string) {
  const family = isIP(host)
  if (family === 4) return !restricted.check(host)
  return (
    family === 6 &&
    !host.includes('%') &&
    globalIPv6.check(host, 'ipv6') &&
    !restricted.check(host, 'ipv6')
  )
}

export function publicPreviewURL(value: string) {
  if (value.length > 8192) return
  const url = webURL(value)
  if (
    !url ||
    url.port ||
    url.hostname.endsWith('.') ||
    /(?:^|\.)(?:local|localhost|internal|intranet|lan|corp|onion|arpa|home|invalid|test|example)$/.test(
      url.hostname,
    )
  )
    return
  const info = parse(url.hostname)
  if (info.isIp || !info.isIcann || !info.domain) return
  let path: string
  try {
    path = decodeURIComponent(url.pathname + url.search)
  } catch {
    return
  }
  if (
    /(?:^|[/?&=_-])(?:log[-_]?out|sign[-_]?out|unsubscribe|opt[-_]?out|delete|activate|reset[-_]?password|access_token|auth_token|id_token|magic[-_]link|token)(?:$|[/?&=_-])/i.test(
      path,
    )
  )
    return
  url.protocol = 'https:'
  url.hash = ''
  return url
}

const types = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/x-icon',
  'image/vnd.microsoft.icon',
]
const pageTypes = ['text/html', 'application/xhtml+xml']

// Resolve through the Profile's DNS policy. Use that exact address for
// the TLS socket, keeping the original name for SNI and certificate checks.
// Never send cookies or bypass a managed proxy to issue a preview.
async function get(session: Session, url: URL, image: boolean, signal: AbortSignal) {
  if ((await session.resolveProxy(url.href)) !== 'DIRECT') return
  const { endpoints } = await session.resolveHost(url.hostname)
  if (!endpoints.length || endpoints.some(({ address }) => !publicAddress(address)) || signal.aborted)
    return
  const { address } = endpoints.find((e) => e.family === 'ipv4') ?? endpoints[0]
  return new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    const request = https.get(
      {
        host: address,
        servername: url.hostname,
        port: 443,
        path: url.pathname + url.search,
        agent: false,
        signal,
        headers: {
          Host: url.host,
          Accept: (image ? types : pageTypes).join(', '),
          'Accept-Encoding': 'identity',
          'User-Agent': 'Arc-Rebuilt/1.0 (link preview)',
          'Sec-Purpose': 'prefetch',
        },
      },
      resolve,
    )
    request.once('error', reject)
  })
}

export async function previewResource(
  session: Session,
  address: string,
  signal: AbortSignal,
  image?: { origin: string; limit: number },
) {
  let url = publicPreviewURL(address)
  for (let i = 0; url && i <= 3 && !signal.aborted; i++) {
    if (image && url.origin !== image.origin) return
    const res = await get(session, url, !!image, signal)
    if (!res) return
    try {
      const status = res.statusCode ?? 0
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        const redirect = URL.parse(res.headers.location, url)
        url = redirect?.protocol === 'https:' ? publicPreviewURL(redirect.href) : undefined
        continue
      }
      const type = res.headers['content-type']?.split(';')[0].trim().toLowerCase() ?? ''
      if (
        status !== 200 ||
        !(image ? types : pageTypes).includes(type) ||
        /attachment/i.test(res.headers['content-disposition'] ?? '') ||
        /\b(?:nosnippet|none)\b/i.test(String(res.headers['x-robots-tag'] ?? '')) ||
        (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')
      )
        return
      const response = new Response(Readable.toWeb(res) as ReadableStream<Uint8Array>)
      const data = await limitedBody(response, image?.limit ?? 768 * 1024, !image)
      if (!data) return
      return { url, type, data }
    } finally {
      res.destroy()
    }
  }
  return undefined
}
