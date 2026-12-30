import type { Session, WebContents } from 'electron'
import type { Launch } from './guestInfo'
import { transferRetention } from './extensionRetention'
import { whenMainNavigation, type WindowContext } from './windows'

interface Slot {
  title: string
  url: string
  favIconUrl?: string
  lastAccessed: number
  resume?: (adopted: boolean) => void
  waking?: boolean
}
export interface Swap {
  context: WindowContext
  profileId: string
  pageId: string
  extensionId: string
  retiring: WebContents
  oldId: number
  session: Session
  retention?: string
  slot: Slot
  next?: WebContents
  removed?: unknown[]
  refresh?: () => void
  authorized?: boolean
  reserved?: boolean
}
export const discardRequests = new Map<string, Swap>()
const sleeping = new WeakMap<WebContents, Slot>()

export function hasDiscard(guest: WebContents) {
  return sleeping.has(guest)
}

// Reserve before allocating a guest. On the webview fallback Electron
// can attach after the request has timed out. Keep that guest unloaded
// even if the temporary ticket is gone by then.
const reservations = new WeakMap<Launch, { slot: Slot; retention?: string }>()
export function reserveDiscard(ctx: WindowContext, launch: Launch, session: Session) {
  if (!launch.discard) return true
  const swap = discardRequests.get(launch.discard)
  if (
    !swap?.authorized ||
    swap.reserved ||
    swap.context !== ctx ||
    swap.session !== session ||
    swap.pageId !== launch.pageId ||
    swap.profileId !== launch.profileId ||
    swap.slot.url !== launch.url
  )
    return false
  swap.reserved = true
  reservations.set(launch, { slot: swap.slot, retention: swap.retention })
  return true
}

export function attachDiscard(launch: Launch, guest: WebContents) {
  if (!launch.discard) return
  const reservation = reservations.get(launch)
  if (!reservation) return
  reservations.delete(launch)
  const swap = discardRequests.get(launch.discard)
  if (swap) swap.next = guest
  sleeping.set(guest, reservation.slot)
  if (reservation.retention) transferRetention(guest, reservation.retention)
}

export function deferNavigation(guest: WebContents, resume: (adopted: boolean) => void) {
  const slot = sleeping.get(guest)
  if (!slot) return false
  // A directed search or other caller may load an explicit URL
  // without going through tabs.update. Observe that navigation, with
  // no second request to the page that was put to sleep.
  const unwatch = whenMainNavigation(guest, (event) => {
    if (!event.isSameDocument) resumeDiscarded(guest, true)
  })
  slot.resume = (adopted) => {
    unwatch()
    resume(adopted)
  }
  return true
}

export function resumeDiscarded(guest: WebContents, adopted = false) {
  const slot = sleeping.get(guest)
  if (!slot?.resume || guest.isDestroyed()) return false
  const load = slot.resume
  delete slot.resume
  slot.waking = true
  // Keep the last address through the leading loading event. Once the
  // actual document commits, ordinary title and URL events take over.
  const forget = () => {
    sleeping.delete(guest)
    guest.off('did-navigate', forget)
    guest.off('did-stop-loading', forget)
    if (!guest.isDestroyed()) guest.emit('tab-updated')
  }
  guest.once('did-navigate', forget)
  guest.once('did-stop-loading', forget)
  guest.emit('tab-updated')
  load(adopted)
  return true
}

export function discardedDetails(guest: WebContents, details: object) {
  const slot = sleeping.get(guest)
  if (!slot) return
  Object.assign(details, {
    discarded: !slot.waking,
    title: slot.title,
    url: slot.url,
    favIconUrl: slot.favIconUrl,
    status: slot.waking && guest.isLoading() ? 'loading' : 'unloaded',
  })
}

export const discardedTime = (guest: WebContents) => sleeping.get(guest)?.lastAccessed
export const discardedURL = (guest: WebContents) => sleeping.get(guest)?.url

// The legacy webview can disappear before its replacement attaches.
// Keep group and opener IDs stable across this gap. Registration will
// reindex the window, or this callback does it if registration fails.
export function deferTabRemoval(guest: WebContents, refresh: () => void) {
  for (const swap of discardRequests.values()) {
    if (swap.retiring !== guest || !swap.authorized || swap.next) continue
    swap.refresh = refresh
    return true
  }
  return false
}

// A discard emits one replacement. If replacement
// fails after disposal, deliver the deferred removal to keep clients in sync.
export function replacingTab(session: Session, name: string, args: unknown[]) {
  if (!discardRequests.size) return false
  for (const swap of discardRequests.values()) {
    if (swap.session !== session || !swap.authorized) continue
    if (name === 'tabs.onRemoved' && args[0] === swap.oldId) {
      swap.removed = args
      return true
    }
    const next = swap.next
    if (!next || next.isDestroyed()) continue
    if (
      (name === 'tabs.onCreated' && (args[0] as chrome.tabs.Tab)?.id === next.id) ||
      (name === 'tabs.onUpdated' && args[0] === next.id)
    )
      return true
  }
  return false
}
