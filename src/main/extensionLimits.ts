import type { Session, WebContents } from 'electron'
import type { ContentOwners } from '../shared/extensionContent'
import { webURL } from '../shared/webURL'
import { guestPreferences } from './guestInfo'

export const contentControls = new WeakMap<
  Session,
  {
    read: (ext: { id: string; path?: string; version: string }) => number | undefined
    change: (id: string, enabled: boolean) => void
    owners: (origin: string) => ContentOwners
    permissionsChanged: (id: string) => void
  }
>()

export function extensionBlock(ses: Session, origin: string | undefined, key: string) {
  return !!(origin && contentControls.get(ses)?.owners(origin)[key]?.length)
}

// Apply the extra mute independently of the tab's own choice. Clearing a
// rule must never unmute a tab or website the user has muted separately.
export function updateGuestSound(guest: WebContents, muted = guestPreferences.get(guest.id)?.muted) {
  if (muted === undefined || guest.isDestroyed()) return
  const blocked = muted || extensionBlock(guest.session, webURL(guest.getURL())?.origin, 'sound')
  if (guest.audioMuted !== blocked) guest.setAudioMuted(blocked)
}
