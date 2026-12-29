import type { Profile } from '../shared/types'

// Chromium's insecure_download_blocking.cc exempts this small set on
// ordinary HTTP. Look only at the final suffix, never at the MIME type
// supplied by the site. Mixed content and strict HTTPS have no exemption.
const ordinary = new Set(
  (
    'txt css json csv tsv jpg jpeg png gif tif tiff ico webp avif ' +
    'aac midi ogg wav webm mp3 mp4 m4a flac mpeg mov wmv'
  ).split(' '),
)

function local(url: URL) {
  const name = url.hostname.replace(/\.$/, '')
  return /(^|\.)localhost$/.test(name) || name === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(name)
}

function insecureSite(url: URL | null) {
  return url?.protocol === 'http:' && !local(url) ? url.host : undefined
}

// Return just the untrusted host for the browser's confirmation. Never
// retain a referring page, a redirect URL, a query or a local path.
export function insecureDownload(
  filename: string,
  source: string,
  redirects: string[],
  initiator: string,
  mode: Profile['httpsFirst'],
) {
  const final = URL.parse(source)
  if (final && local(final)) return
  const origin = URL.parse(initiator)
  let site = insecureSite(final)
  for (const address of redirects) {
    if (site) break
    site = insecureSite(URL.parse(address))
  }
  const mixed = site && origin?.protocol === 'https:'
  site ??= insecureSite(origin)
  if (!site) return
  const extension = /\.([a-z0-9]+)$/i.exec(filename)?.[1].toLowerCase()
  if (!mixed && mode !== 'strict' && extension && ordinary.has(extension)) return
  return site
}
