import { appAddress, incomingEmail, invalidWebPort, typedApplication } from './appLinks'
import { handleProtocol, protocolLabel } from './protocolHandlers'
import type { Mode, Profile } from './types'

// Only an address entered in the browser's own field can use this path.
// Do not copy the destination into ranking memory or a URL preview.
export function typedLink(profile: Profile, mode: Mode | undefined, value: string) {
  const text = value.trim()
  const scheme = appAddress(text)
  if (!scheme) {
    if (invalidWebPort(text)) return { type: 'unsupported' as const, target: '' }
    return
  }
  const website =
    (mode ?? 'browser') === 'browser' &&
    (scheme !== 'mailto' || incomingEmail(text)) &&
    handleProtocol(profile, text)
  if (website)
    return { type: 'web' as const, website, target: new URL(website).host, label: protocolLabel(scheme) }
  const app = typedApplication(text)
  if (app) return { type: 'native' as const, target: app.scheme, label: app.label }
  return { type: 'unsupported' as const, target: '' }
}
