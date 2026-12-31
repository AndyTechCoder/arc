export const defaultPanelWidth = 360
export const minPanelWidth = 240
export const maxPanelWidth = 800
export const panelTop = 34

// Remember the requested width as the window shrinks. The narrow-window
// limit is temporary and must not overwrite an imported preference.
export function panelWidth(value: unknown, available = Infinity) {
  const preferred = typeof value === 'number' && Number.isFinite(value) ? value : defaultPanelWidth
  const room = Math.max(0, Math.floor(available) - 252)
  return Math.min(room, maxPanelWidth, Math.max(minPanelWidth, Math.round(preferred)))
}

export type PanelHeading = {
  key: string
  profileId: string
  id: string
  name: string
  title: string
  layered?: boolean
  tabId?: number
}

export type ExtensionPanelRequest =
  | { op: 'action' | 'open'; profileId: string; id: string; tabId: number }
  | { op: 'hide' | 'close' | 'focus'; key: string }
  | { op: 'layout'; key: string; width: number; covered: boolean; left?: number }

export type PanelOptions = { enabled?: boolean; path?: string; tabId?: number }

export function extensionPage(id: string, value: URL | null) {
  return (
    value?.protocol === 'chrome-extension:' &&
    value.hostname === id &&
    !value.port &&
    !value.username &&
    !value.password
  )
}

// Only a package-relative document can occupy the panel. Keep query
// strings and fragments as many extensions use a single-page router.
export function panelURL(id: string, path: unknown) {
  if (
    !/^[a-p]{32}$/.test(id) ||
    typeof path !== 'string' ||
    path.length > 4096 ||
    !path ||
    path !== path.trim() ||
    /[\\\x00-\x1f\x7f]/.test(path) ||
    /^(?:[a-z][a-z0-9+.-]*:|\/\/|[?#])/i.test(path)
  )
    return
  const pathname = path.split(/[?#]/, 1)[0]
  try {
    for (const part of pathname.split('/')) {
      const decoded = decodeURIComponent(part)
      if (decoded === '.' || decoded === '..' || /[\\/\x00-\x1f\x7f]/.test(decoded)) return
    }
  } catch {
    return
  }
  const url = URL.parse(path, 'chrome-extension://' + id + '/')
  return url && extensionPage(id, url) && url.pathname.length > 1 ? url : undefined
}
