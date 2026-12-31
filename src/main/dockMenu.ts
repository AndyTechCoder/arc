import { app, Menu } from 'electron'
import type { WindowOptions } from '../shared/bridge'
import { closeLittleWindows } from './unload'
import { send, windows } from './windows'

function littleWindows() {
  return [...windows.values()].filter(
    (c) => c.options.mode === 'little' && !c.promoted && !c.firstPaint && !c.window.isDestroyed(),
  )
}

export function hasLittleWindows() {
  return littleWindows().length > 0
}

export function closeAllLittleWindows() {
  void closeLittleWindows(littleWindows())
}

export function closeLittleItem() {
  return {
    id: 'closeLittle',
    label: 'Close Little Arc Windows',
    enabled: hasLittleWindows(),
    click: closeAllLittleWindows,
  }
}

function showLittleWindows() {
  // Restore in order, leaving the most recently used panel in front.
  const list = littleWindows().sort((a, b) => (a.lastFocus ?? 0) - (b.lastFocus ?? 0))
  for (const { window } of list) {
    if (window.isMinimized()) window.restore()
    window.show()
  }
  list.at(-1)?.window.focus()
}

let offered: boolean | undefined
export function updateLittleMenus(open: (options: WindowOptions) => unknown) {
  const enabled = hasLittleWindows()
  if (enabled === offered) return
  offered = enabled
  // Only the availability goes to the other windows. Collect the actual
  // group at click time and run the same unload checks as the Dock.
  const row = Menu.getApplicationMenu()?.getMenuItemById('closeLittle')
  if (row) {
    row.enabled = enabled
    row.visible = enabled
  }
  for (const ctx of windows.values()) send(ctx, 'littleWindowsChanged', enabled)
  if (process.platform !== 'darwin' || !app.dock) return
  // The Dock also works with no regular window. Do not wake an existing
  // browser just to dispatch a New Window command through its renderer.
  const menu = Menu.buildFromTemplate([
    { id: 'newWindow', label: 'New Window', click: () => open({ mode: 'browser', command: 'newTab' }) },
    { id: 'incognito', label: 'New Incognito Window', click: () => open({ mode: 'incognito' }) },
    { type: 'separator' },
    { id: 'showLittle', label: 'Show Little Arc Windows', enabled, click: showLittleWindows },
    closeLittleItem(),
  ])
  app.dock.setMenu(menu)
}
