import type { WebAuthnAccount } from 'electron'
import { getDomain } from 'tldts'
import { secureWebOrigin } from '../shared/urls'

function label(text?: string) {
  // Account names come from a site. Render them as isolated plain text.
  return (
    text
      ?.replace(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 256) || ''
  )
}

export function passkeyAccount(address: string, relyingPartyId: string, accounts: WebAuthnAccount[]) {
  const origin = secureWebOrigin(address)
  if (!origin || !accounts.length || accounts.length > 128) return
  const host = new URL(origin).hostname
  const site = relyingPartyId.toLowerCase()
  if (!/^[a-z0-9.-]{1,253}$/.test(site)) return
  // Chromium validates the RP. Only present a site on this origin or
  // its registrable parent, never a lookalike or an unrelated site.
  if (host !== site && !(host.endsWith('.' + site) && getDomain(site, { allowPrivateDomains: true })))
    return
  const ids = new Set(accounts.map((a) => a.credentialId))
  if (ids.size !== accounts.length || ids.has('')) return
  const rows = accounts.map(({ name, displayName }, index) => {
    const user = label(name)
    const display = label(displayName)
    return {
      title: user || display || 'Passkey ' + (index + 1),
      subtitle: user && user !== display ? display : '',
    }
  })
  return { origin, site, rows }
}

export type PasskeyPrompt = NonNullable<ReturnType<typeof passkeyAccount>>
