import type { Extension } from 'electron'
import { ExtensionMenuItems } from './extensionMenuItems'
import type { LibraryDB } from './storage'

type Snapshot = { path: string; version: string; items: unknown }
const pending = new Set<MenuStorage>()

// Flush before closing SQLite, including a change made just before Cmd-Q.
export function flushExtensionMenus() {
  for (const storage of pending) storage.flush()
}

export class MenuStorage {
  private timer?: ReturnType<typeof setTimeout>
  private changes = new Map<string, { ext: Extension; items: ExtensionMenuItems } | null>()
  private key: string

  constructor(
    private library: Pick<LibraryDB, 'get' | 'put'>,
    profile: string,
  ) {
    this.key = 'extension-menus-' + profile
  }

  private read() {
    return this.library.get<Record<string, Snapshot>>(this.key, {})
  }

  load(ext: Extension) {
    const saved = this.read()[ext.id]
    if (!saved) return new ExtensionMenuItems()
    if (ext.path && saved.path === ext.path && saved.version === ext.version && this.worker(ext))
      return ExtensionMenuItems.restore(saved.items)
    this.forget(ext.id)
    return new ExtensionMenuItems()
  }

  private worker(ext: Extension) {
    return !!ext.manifest.background?.service_worker && ext.manifest.manifest_version === 3
  }

  remember(ext: Extension, items: ExtensionMenuItems) {
    if (!ext.path || !this.worker(ext)) return
    this.changes.set(ext.id, { ext, items })
    pending.add(this)
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), 1000)
    this.timer.unref()
  }

  forget(id: string) {
    this.changes.set(id, null)
    this.flush()
  }

  flush() {
    if (!this.changes.size) return
    clearTimeout(this.timer)
    pending.delete(this)
    try {
      const saved = this.read()
      for (const [id, change] of this.changes) {
        const items = change?.items.snapshot()
        if (change && items?.length)
          saved[id] = { path: change.ext.path, version: change.ext.version, items }
        else delete saved[id]
      }
      this.library.put(this.key, saved)
    } catch (error) {
      console.warn('Unable to save extension menus.', error)
    } finally {
      this.changes.clear()
    }
  }
}
