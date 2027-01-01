import type { WindowState } from './bridge'

export type PageMenu = NonNullable<WindowState['menu']>

// A selected folder may represent several pages, or none. Use the row
// count for Pin, but the distinct page count for clipboard actions.
export function selectionCommands(menu: PageMenu | undefined, hasPage: boolean) {
  const selection = menu?.selection
  const unpin = selection ? selection.pin === 'unpin' : menu?.pinned
  const count = selection?.pages ?? Number(hasPage)
  const copy = count > 1 ? 'Copy URLs' : 'Copy URL'
  return {
    close: {
      enabled: menu?.peek || count > 0,
      title: !menu?.peek && count > 1 ? 'Close Tabs' : 'Close Tab',
    },
    pin: {
      enabled: !menu?.peek && (selection ? !!selection.pin : hasPage),
      title: (unpin ? 'Unpin' : 'Pin') + (selection && selection.rows > 1 ? ' Tabs' : ' Tab'),
    },
    copy: { enabled: count > 0, title: copy },
    markdown: { enabled: count > 0, title: copy + ' as Markdown' },
    quote: { enabled: count === 1, title: 'Copy URL as Quote' },
    newFolder: { enabled: true, title: selection ? 'New Folder from Selection…' : 'New Folder…' },
  }
}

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
const noticeActions = new Set(['print', 'findSelection', 'jumpSelection', 'findNext', 'findPrev'])
const easelActions = new Set(['zoomIn', 'zoomOut', 'resetZoom', 'save', 'reload'])
export const pageCommands = [...documentActions, 'back', 'forward', 'stop']
export function allowsPageCommand(id: string, page?: PageMenu) {
  if (id === 'back' || id === 'forward')
    return !!(page && (page.web || page.file || page.webUI || page.extension || page.source) && page[id])
  if (page?.zoomDisabled && (id === 'zoomIn' || id === 'zoomOut' || id === 'resetZoom')) return false
  if (id === 'stop')
    return !!((page?.web || page?.file || page?.extension || page?.source) && page.loading)
  if (!documentActions.has(id)) return true
  return !!(
    page?.web ||
    (page?.file && fileActions.has(id)) ||
    ((page?.extension || page?.source) &&
      fileActions.has(id) &&
      id !== 'save' &&
      id !== 'pictureInPicture') ||
    (page?.webUI && (settingsActions.has(id) || (!!page.notices && noticeActions.has(id)))) ||
    (page?.easel && easelActions.has(id))
  )
}
