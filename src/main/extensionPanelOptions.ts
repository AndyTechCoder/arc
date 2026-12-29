import type { Extension } from 'electron'
import { panelURL, type PanelOptions } from '../shared/extensionPanel'

export function allowsPanel(ext?: Extension | null, granted = false) {
  const permissions = ext?.manifest.permissions
  const optional = ext?.manifest.optional_permissions
  return (
    ext?.manifest.manifest_version === 3 &&
    ((Array.isArray(permissions) && permissions.includes('sidePanel')) ||
      (granted && Array.isArray(optional) && optional.includes('sidePanel')))
  )
}

export function panelObject(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Expected panel options.')
  return raw as Record<string, unknown>
}
export function panelId(id: unknown) {
  if (id === undefined) return
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1)
    throw Error('Invalid side panel target.')
  return id
}

// Partial updates merge into the entry they address. A newly specified
// tab starts its own entry, even when it uses the same path as the window.
export class PanelPreferences {
  private entries = new Map<number | undefined, PanelOptions>()
  private initial: PanelOptions
  constructor(
    private id: string,
    defaultPath?: unknown,
  ) {
    this.initial = panelURL(id, defaultPath) ? { path: defaultPath as string, enabled: true } : {}
  }
  read(tabId?: number) {
    return this.entries.get(tabId) ?? this.entries.get(undefined) ?? this.initial
  }
  write(raw: unknown) {
    const { enabled, path, tabId: target } = panelObject(raw)
    const tabId = panelId(target)
    if (enabled !== undefined && typeof enabled !== 'boolean') throw Error('Invalid enabled value.')
    if (path !== undefined && (typeof path !== 'string' || !panelURL(this.id, path)))
      throw Error('Expected an extension-relative path.')
    const old = this.entries.get(tabId)
    const next: PanelOptions = { ...(old ?? (tabId === undefined ? this.initial : { tabId })) }
    next.enabled = enabled ?? old?.enabled ?? true
    if (typeof path === 'string') next.path = path
    this.entries.set(tabId, next)
    return next
  }
  forget(tabId: number) {
    this.entries.delete(tabId)
  }
}
