import type { WebContents } from 'electron'
import type { DesktopFrame } from './desktopFrame'
import type { Events, WindowOptions, WindowState } from '../shared/bridge'
import type { WorkspaceStore, LibraryDB } from './storage'

export interface WindowContext {
  window: DesktopFrame
  store: WorkspaceStore
  shared: WorkspaceStore
  library: LibraryDB
  options: WindowOptions
  state: WindowState
  shieldPages?: boolean | 'zap'
  commandBarShield?: number
  captureKeys?: boolean
  windowChanged?: () => void
  dismissLittleSearch?: () => void
  nativeFullscreen?: boolean
  inactive?: boolean
  sharedTab?: boolean
  restoredPages?: Set<string>
  pendingNavigation?: Map<string, import('./navigation').ImportedNavigation>
  promoted?: boolean
  littleTarget?: string
  restoredLittle?: { pageId: string; muted?: boolean; source: number }
  initialChildId?: string
  recentTabWindow?: (spaceId: string) => WindowContext | undefined
  openPageWindow?: (options: {
    mode: 'little' | 'browser'
    url: string
    profileId: string
    spaceId: string
  }) => WindowContext
  littleAffinity?: boolean
  lastFocus?: number
  ready: boolean
  firstPaint?: (stage: 'mounted' | 'painted') => void
  queue: (() => void)[]
}

export const windows = new Map<number, WindowContext>()
// A native page has no DOM embedder. Only the trusted main process can
// register an owner. Auxiliary windows never count as browser pages.
const owners = new WeakMap<WebContents, WindowContext>()
type NavigationObserver = (event: Electron.WebContentsDidStartNavigationEventParams) => void
const navigationObservers = new WeakMap<WebContents, Set<NavigationObserver>>()
// Permanent observers and short-lived work such as toolbar color samples
// share one native listener. A callback can cancel itself during dispatch.
export function whenMainNavigation(guest: WebContents, callback: NavigationObserver) {
  let observers = navigationObservers.get(guest)
  if (!observers) {
    const list = new Set<NavigationObserver>()
    navigationObservers.set(guest, list)
    guest.on('did-start-navigation', (event) => {
      if (event.isMainFrame) for (const watch of [...list]) watch(event)
    })
    observers = list
  }
  observers.add(callback)
  return () => {
    observers.delete(callback)
  }
}

// Page-lifetime observers share one listener for main document commits.
// A callback registered during a navigation starts at the next commit.
// Temporary requests such as Save Page own their cancellation listeners.
type CommitObserver = (url: string) => void
const commits = new WeakMap<WebContents, CommitObserver[]>()
export function whenMainCommit(guest: WebContents, callback: CommitObserver) {
  const prior = commits.get(guest)
  if (prior) {
    prior.push(callback)
    return
  }
  const callbacks = [callback]
  commits.set(guest, callbacks)
  guest.on('did-navigate', (_, url) => {
    callbacks.forEach((watch) => watch(url))
  })
}

// Long-lived features register cleanup for the whole page, across
// navigations and window moves. Keep one destruction listener per page.
// Short-lived dialogs and pending requests still remove their own
// listeners when they finish.
const cleanup = new WeakMap<WebContents, (() => void)[]>()
export function whenDestroyed(guest: WebContents, finish: () => void) {
  const prior = cleanup.get(guest)
  if (prior) {
    prior.push(finish)
    return
  }
  const callbacks = [finish]
  cleanup.set(guest, callbacks)
  guest.once('destroyed', () => {
    cleanup.delete(guest)
    for (const clear of callbacks) {
      try {
        clear()
      } catch (error) {
        console.error('Could not release a page resource', error)
      }
    }
  })
}

const moves = new WeakMap<WebContents, ((target: WindowContext) => void)[]>()
export function whenMoved(guest: WebContents, watch: (target: WindowContext) => void) {
  if (!owners.has(guest)) return () => {}
  const list = moves.get(guest) ?? []
  list.push(watch)
  moves.set(guest, list)
  return () => {
    const index = list.indexOf(watch)
    if (index >= 0) list.splice(index, 1)
  }
}
export function moveGuest(guest: WebContents, target: WindowContext) {
  owners.set(guest, target)
  for (const watch of moves.get(guest)?.slice() ?? []) watch(target)
}
export function hostOfGuest(guest: WebContents | null | undefined) {
  if (!guest || guest.isDestroyed()) return
  const owner = owners.get(guest)
  if (owner) return owner.window.isDestroyed() ? undefined : owner.window.webContents
  return guest.hostWebContents
}
export function fromGuest(guest: WebContents | null) {
  if (!guest || guest.isDestroyed()) return
  const host = hostOfGuest(guest)
  return host && !host.isDestroyed() ? windows.get(host.id) : undefined
}
export function send<K extends keyof Events>(ctx: WindowContext, name: K, payload: Events[K]) {
  // Native windows and their control views can finish closing in either order.
  if (ctx.window.isDestroyed() || ctx.window.webContents.isDestroyed()) return
  if (!ctx.ready) {
    ctx.queue.push(() => send(ctx, name, payload))
  } else {
    ctx.window.webContents.send('arc:notice:' + name, payload)
  }
}
export function broadcast<K extends keyof Events>(
  store: WorkspaceStore,
  name: K,
  payload: Events[K],
  except?: WindowContext,
) {
  for (const ctx of windows.values()) {
    if (ctx.store === store && ctx !== except) send(ctx, name, payload)
  }
  // Only the standalone window's list, selection and archive are private to
  // it. Keep preferences, saved media and library data in the Profile.
  const sender = [...windows.values()].find((c) => c.store === store)
  if (!sender) return
  const peers = new Set([
    sender.shared,
    ...[...windows.values()].filter((c) => c.shared === sender.shared).map((c) => c.store),
  ])
  peers.delete(store)
  if (!peers.size) return
  if (name === 'patch') {
    const { patches } = payload as Events['patch']
    for (const peer of peers) {
      const changes = patches.flatMap((p) => {
        const [area, i, key] = p.path
        if (['settings', 'docs', 'media', 'boosts'].includes(String(area))) return [p]
        if (area !== 'profiles' || typeof i !== 'number' || !key || key === 'favorites') return []
        const at = peer.data.profiles.findIndex((v) => v.id === store.data.profiles[i]?.id)
        if (at < 0) return []
        return [{ ...p, path: ['profiles', at, ...p.path.slice(2)] }]
      })
      if (!changes.length || peer.commit(peer.revision, changes)) continue
      for (const c of windows.values())
        if (c.store === peer) send(c, 'patch', { revision: peer.revision, patches: changes })
    }
  } else if (
    name === 'download' ||
    name === 'downloadLinks' ||
    name === 'removeDownload' ||
    name === 'historyChanged' ||
    name === 'visitRecorded' ||
    name === 'bookmarksChanged' ||
    name === 'extensionViewsChanged' ||
    name === 'extensionsChanged'
  ) {
    for (const c of windows.values()) if (peers.has(c.store)) send(c, name, payload)
  }
}
export function partition(id: string, incognito: boolean) {
  return incognito ? 'private-' + id : 'persist:arc-' + id
}
