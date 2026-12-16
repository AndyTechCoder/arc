import type { BrowserWindow, WebContents } from 'electron'
import type { Events, WindowOptions, WindowState } from '../shared/bridge'
import type { WorkspaceStore, LibraryDB } from './storage'

export interface WindowContext {
  window: BrowserWindow
  store: WorkspaceStore
  library: LibraryDB
  options: WindowOptions
  state: WindowState
  promoted?: boolean
  ready: boolean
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
}
export function partition(id: string, incognito: boolean) {
  return incognito ? 'private-' + id : 'persist:arc-' + id
}
