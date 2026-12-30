import { whenExtensionUnloads } from './extensionEvents'
import type { WebContents, Session } from 'electron'
import { extensionHost } from './extensionHost'
import { fromGuest, send } from './windows'

// This flag follows a running tab even across a navigation or window
// handoff. It must not turn into a permanent exception for the whole site.
const kept = new WeakMap<WebContents, string>()
export const autoDiscardable = (guest: WebContents) => !kept.has(guest)
export const retentionOwner = (guest: WebContents) => kept.get(guest)
export function transferRetention(guest: WebContents, owner: string) {
  if (guest.session.extensions.getExtension(owner)) kept.set(guest, owner)
}

export function setDiscardable(guest: WebContents, owner: string, value: boolean) {
  const ctx = fromGuest(guest)
  if (!ctx || guest.isDestroyed()) return
  const changed = autoDiscardable(guest) !== value
  if (value) kept.delete(guest)
  else kept.set(guest, owner)
  if (!changed) return
  send(ctx, 'tabRetention', { id: guest.id, autoDiscardable: value })
  guest.emit('tab-updated')
}
export function watchRetention(ses: Session) {
  whenExtensionUnloads(ses, (ext) => {
    const store = extensionHost(ses)?.ctx?.store
    if (!store) return
    for (const guest of store.tabs) {
      if (kept.get(guest) === ext.id && !guest.isDestroyed()) setDiscardable(guest, ext.id, true)
    }
  })
}
