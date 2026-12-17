import type { BrowserWindow, WebContents } from 'electron'
import type { Events, WindowOptions, WindowState } from '../shared/bridge'
import type { WorkspaceStore, LibraryDB } from './storage'

export interface WindowContext {
  window: BrowserWindow
  store: WorkspaceStore
  shared: WorkspaceStore
  library: LibraryDB
  options: WindowOptions
  state: WindowState
  shieldPages?: boolean
  captureKeys?: boolean
  windowChanged?: () => void
  nativeFullscreen?: boolean
  inactive?: boolean
  sharedTab?: boolean
  promoted?: boolean
  lastFocus?: number
  ready: boolean
  firstPaint?: () => void
  queue: (() => void)[]
}

export const windows = new Map<number, WindowContext>()
export function fromGuest(guest: WebContents | null) {
  if (!guest || guest.isDestroyed()) return
  const host = guest.hostWebContents
  return host && !host.isDestroyed() ? windows.get(host.id) : undefined
}
export function send<K extends keyof Events>(ctx: WindowContext, name: K, payload: Events[K]) {
  if (!ctx.ready) {
    ctx.queue.push(() => send(ctx, name, payload))
  } else if (!ctx.window.isDestroyed()) {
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
    name === 'removeDownload' ||
    name === 'historyChanged' ||
    name === 'visitRecorded' ||
    name === 'extensionsChanged'
  ) {
    for (const c of windows.values()) if (peers.has(c.store)) send(c, name, payload)
  }
}
export function partition(id: string, incognito: boolean) {
  return incognito ? 'private-' + id : 'persist:arc-' + id
}
