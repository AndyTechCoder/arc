import type { WebContents } from 'electron'
import { webURL } from '../shared/urls'
import type { CertificateInfo } from '../shared/networkFailure'
import { whenMainNavigation } from './windows'

const lastFailure = new WeakMap<WebContents, { origin: string; reason: string; info: CertificateInfo }>()

function label(value: string) {
  return value
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .trim()
    .slice(0, 256)
}

// Observe only the failed top-level handshake. Never override Chromium's
// trust decision or make a second request to recover certificate details.
export function watchCertificateFailure(guest: WebContents) {
  whenMainNavigation(guest, (event) => {
    if (!event.isSameDocument) lastFailure.delete(guest)
  })
  guest.on('certificate-error', (_event, url, error, certificate, _decision, main) => {
    if (!main) return
    const site = webURL(url)
    if (site?.protocol !== 'https:') return
    lastFailure.set(guest, {
      origin: site.origin,
      reason: error.replace(/^net::/i, ''),
      info: {
        subject: label(certificate.subjectName),
        issuer: label(certificate.issuerName),
        from: certificate.validStart * 1000,
        until: certificate.validExpiry * 1000,
      },
    })
  })
}

export function failedCertificate(guest: WebContents, origin: string, reason: string) {
  const match = lastFailure.get(guest)
  if (
    !match ||
    match.origin !== origin ||
    match.reason !== reason ||
    guest.isDestroyed() ||
    webURL(guest.getURL())?.origin !== origin
  )
    return
  return match.info
}
