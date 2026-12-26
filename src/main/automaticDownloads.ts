import type { WebContents } from 'electron'
import { extensionBlock } from './extensionLimits'
import { checkSiteGrants } from '../shared/permissions'
import { webURL } from '../shared/urls'
import type { WindowContext } from './windows'

export const multipleFiles = 'automatic-downloads'
export type AskDownload = (
  owner: WindowContext,
  guest: WebContents,
  origin: string,
  answer: (allow: boolean) => void,
) => void

// Chromium can attribute an entire batch to a single user gesture. Count
// distinct interactions with the tab, not DownloadItem.hasUserGesture().
const started = new WeakSet<WebContents>()
const prompts = new WeakMap<WebContents, { origin: string; answer: Promise<boolean>; count: number }>()

export function downloadInteraction(guest: WebContents) {
  if (!prompts.has(guest)) started.delete(guest)
}

export function multipleDownloadDecision(
  owner: WindowContext,
  guest: WebContents,
  profileId: string,
  origin: string,
  ask: AskDownload,
): boolean | Promise<boolean> {
  // Electron reports the initiating frame's origin, including for blob
  // URLs and redirects. A browser-initiated download has no web initiator.
  if (!origin) return true
  if (!started.has(guest)) {
    started.add(guest)
    return true
  }
  if (webURL(guest.getURL())?.origin !== origin) return false
  const p = owner.shared.data.profiles.find((p) => p.id === profileId)
  if (!p || extensionBlock(guest.session, origin, multipleFiles)) return false
  const decision = checkSiteGrants(p, origin, [multipleFiles])
  if (decision.denied || decision.allowed) return decision.allowed
  const current = prompts.get(guest)
  if (current) {
    // Match Chromium's bound on the number of items behind one prompt.
    if (origin !== current.origin || current.count >= 50) return false
    current.count++
    return current.answer
  }
  const answer = new Promise<boolean>((resolve) => ask(owner, guest, origin, resolve))
  prompts.set(guest, { origin, answer, count: 1 })
  void answer.then(
    () => prompts.delete(guest),
    () => prompts.delete(guest),
  )
  return answer
}
