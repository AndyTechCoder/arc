import { app, Menu } from 'electron'
import type { WindowOptions } from '../shared/bridge'
import { closeLittleWindows } from './unload'
import { windows } from './windows'

function littleWindows() {
  return [...windows.values()].filter(
    (c) => c.options.mode === 'little' && !c.promoted && !c.firstPaint && !c.window.isDestroyed(),
  )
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
export function updateDock(open: (options: WindowOptions) => unknown) {
  if (process.platform !== 'darwin' || !app.dock) return
  const enabled = littleWindows().length > 0
  if (enabled === offered) return
  // The Dock also works with no regular window. Do not wake an existing
  // browser just to dispatch a New Window command through its renderer.
  const menu = Menu.buildFromTemplate([
    { id: 'newWindow', label: 'New Window', click: () => open({ mode: 'browser', command: 'newTab' }) },
    { id: 'incognito', label: 'New Incognito Window', click: () => open({ mode: 'incognito' }) },
    { type: 'separator' },
    { id: 'showLittle', label: 'Show Little Arc Windows', enabled, click: showLittleWindows },
    {
      id: 'closeLittle',
      label: 'Close Little Arc Windows',
      enabled,
      click: () => {
        void closeLittleWindows(littleWindows())
      },
    },
  ])
  app.dock.setMenu(menu)
  offered = enabled
}
