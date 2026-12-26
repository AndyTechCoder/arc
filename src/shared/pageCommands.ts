import type { WindowState } from './bridge'

export type PageMenu = NonNullable<WindowState['menu']>

export function sidebarCommand(hidden: boolean, mediaSidebar?: boolean) {
  return (mediaSidebar ?? !hidden) ? 'Hide Sidebar' : 'Show Sidebar'
}

// Only commands supported by the active surface are actionable. Both the
// application menu and the Command Bar consume this same capability table.
const documentActions = new Set([
  'capture',
  'captureFull',
  'portrait',
  'pictureInPicture',
  'cast',
  'save',
  'print',
  'find',
  'findSelection',
  'findNext',
  'findPrev',
  'jumpSelection',
  'zoomIn',
  'zoomOut',
  'resetZoom',
  'source',
  'devtools',
  'inspect',
  'console',
  'devMode',
  'network',
  'reload',
  'forceReload',
  'clearSiteCookies',
  'clearSiteCache',
])
const fileActions = new Set([
  'save',
  'pictureInPicture',
  'print',
  'find',
  'findSelection',
  'findNext',
  'findPrev',
  'jumpSelection',
  'zoomIn',
  'zoomOut',
  'resetZoom',
  'devtools',
  'inspect',
  'console',
  'network',
  'reload',
  'forceReload',
])
const settingsActions = new Set(['reload', 'forceReload', 'find'])
const easelActions = new Set(['zoomIn', 'zoomOut', 'resetZoom', 'save', 'reload'])
export const pageCommands = [...documentActions, 'back', 'forward', 'stop']
export function allowsPageCommand(id: string, page?: PageMenu) {
  if (id === 'back' || id === 'forward')
    return !!(page && (page.web || page.file || page.webUI || page.extension) && page[id])
  if (page?.zoomDisabled && (id === 'zoomIn' || id === 'zoomOut' || id === 'resetZoom')) return false
  if (id === 'stop') return !!((page?.web || page?.file || page?.extension) && page.loading)
  if (!documentActions.has(id)) return true
  return !!(
    page?.web ||
    (page?.file && fileActions.has(id)) ||
    (page?.extension && fileActions.has(id) && id !== 'save' && id !== 'pictureInPicture') ||
    (page?.webUI && settingsActions.has(id)) ||
    (page?.easel && easelActions.has(id))
  )
}
