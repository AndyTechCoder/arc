import {
  BrowserWindow,
  Menu,
  clipboard,
  type MenuItemConstructorOptions as MenuEntry,
  type WebContents,
  type ContextMenuParams,
} from 'electron'
import { extensionMenu } from './extensions'
import { accelerator, commandsById, keyFor } from '../shared/commands'
import { permitsQuote } from '../shared/quotes'
import { cleanURL, webURL } from '../shared/urls'
import type { NativeMenuItem, MenuPosition, LinkMessage } from '../shared/bridge'
import { send, windows, type WindowContext } from './windows'

const mac = process.platform === 'darwin'
const divider: MenuEntry = { type: 'separator' }
export function installMenu(show: () => WindowContext, keys: Record<string, string>) {
  const invoke = (id: string) => {
    const win = BrowserWindow.getFocusedWindow()
    const ctx = win && windows.get(win.webContents.id)
    if (ctx?.options.mode === 'settings' && (id === 'close' || id === 'closeWindow')) return win?.close()
    send(ctx ?? show(), 'command', id)
  }
  const cmd = (id: string, title?: string): MenuEntry => ({
    label: title ?? commandsById.get(id)?.title ?? id,
    accelerator: accelerator(keyFor(id, keys), mac),
    click: () => invoke(id),
  })
  const actions = (...ids: string[]) => ids.map((id) => (id === '-' ? divider : cmd(id)))
  const template: MenuEntry[] = [
    {
      label: 'Arc',
      submenu: [
        ...actions('about', '-', 'settings', 'import', 'defaultBrowser', '-'),
        ...(mac
          ? [
              { role: 'services' as const },
              divider,
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              divider,
            ]
          : []),
        { role: 'quit' },
      ],
    },
    {
      label: 'File',
      submenu: [
        ...actions(
          'newTab',
          'newWindow',
          'blank',
          'incognito',
          'little',
          '-',
          'reopen',
          'location',
          '-',
          'boost',
          'newProfile',
          'newNote',
          'noteSplit',
          'newEasel',
          '-',
          'closeWindow',
          'close',
          '-',
          'capture',
          'captureFull',
          'portrait',
          '-',
          'save',
          'print',
        ),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        divider,
        { role: 'cut' },
        { role: 'copy' },
        ...actions('copy', 'markdown', 'quote'),
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' },
        divider,
        { label: 'Find', submenu: actions('find', 'findNext', 'findPrev') },
        ...(mac
          ? [
              {
                label: 'Speech',
                submenu: [{ role: 'startSpeaking' as const }, { role: 'stopSpeaking' as const }],
              },
            ]
          : []),
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Appearance', submenu: actions('auto', 'light', 'dark') },
        divider,
        ...actions(
          'sidebar',
          'toolbar',
          'expandPins',
          'collapsePins',
          '-',
          'stop',
          'reload',
          'forceReload',
          'clearSiteCookies',
          'clearSiteCache',
          'clearData',
          '-',
          'split',
          'vertical',
          'removePane',
          'separate',
          'expandPane',
          '-',
          'resetZoom',
          'zoomIn',
          'zoomOut',
          '-',
        ),
        {
          label: 'Developer',
          submenu: actions(
            'source',
            'devtools',
            'console',
            'network',
            'inspect',
            'devMode',
            'taskManager',
          ),
        },
        divider,
        cmd('fullscreen'),
      ],
    },
    {
      label: 'Spaces',
      submenu: actions(
        'newSpace',
        'theme',
        'editSpace',
        'profile',
        '-',
        'nextSpace',
        'previousSpace',
        '-',
        'manageSpaces',
      ),
    },
    {
      label: 'Tabs',
      submenu: actions(
        'newTab',
        'pin',
        'moveTo',
        'newFolder',
        '-',
        'nextTab',
        'previousTab',
        'reveal',
        '-',
        'clearToday',
        'resetSpace',
      ),
    },
    { label: 'Archive', submenu: actions('back', 'forward', '-', 'history', 'archive', 'clearArchive') },
    { label: 'Extensions', submenu: actions('openExtensions', 'addExtension', 'extensions') },
    {
      label: 'Window',
      role: 'window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        divider,
        ...actions('library', 'downloads', 'documents', 'media', 'boosts'),
        divider,
        ...(mac ? [{ role: 'front' as const }] : [cmd('newWindow')]),
      ],
    },
    { label: 'Help', role: 'help', submenu: actions('help', 'shortcuts', 'taskManager', 'export') },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

export function nativeMenu(ctx: WindowContext, items: NativeMenuItem[], point?: MenuPosition) {
  return new Promise<string | null>((resolve) => {
    const convert = (item: NativeMenuItem): MenuEntry => {
      if (!item.label) return divider
      if (mac && item.shareURL && webURL(item.shareURL)) {
        return { label: item.label, role: 'shareMenu', sharingItem: { urls: [item.shareURL] } }
      }
      return {
        label: item.label.replace(/&/g, '&&'),
        type: item.submenu ? 'submenu' : item.checked === undefined ? 'normal' : 'checkbox',
        checked: item.checked,
        submenu: item.submenu?.map(convert),
        enabled: !item.disabled,
        accelerator: item.key ? accelerator(item.key, mac) : undefined,
        registerAccelerator: false,
        click: (_item, _window, event) =>
          resolve(event?.altKey && item.optionId !== undefined ? item.optionId : (item.id ?? null)),
      }
    }
    const menu = Menu.buildFromTemplate(items.map(convert))
    menu.popup({
      window: ctx.window,
      x: point && Math.round(point.x),
      y: point && Math.round(point.y),
      callback: () => setImmediate(() => resolve(null)),
    })
  })
}

export function pageMenu(
  ctx: WindowContext,
  guest: WebContents,
  p: ContextMenuParams,
  referrer = false,
) {
  const items: MenuEntry[] = []
  const action = (id: string) => () => send(ctx, 'command', id)
  const open =
    (where: LinkMessage['where'], url = p.linkURL) =>
    () =>
      send(ctx, 'link', { where, url, id: guest.id })
  const command = (label: string, id: string, enabled = true): MenuEntry => ({
    label,
    click: action(id),
    enabled,
  })
  if (webURL(p.linkURL)) {
    items.push(
      { label: 'Open Link in New Tab', click: open('background') },
      { label: 'Open Link in Peek', click: open('peek') },
      { label: 'Open Link in Split View', click: open('split') },
      { label: 'Open Link in Little Arc', click: open('little') },
      { label: 'Open Link in New Window', click: open('window') },
      divider,
      { label: 'Save Link As…', click: () => guest.downloadURL(p.linkURL) },
      { label: 'Copy Link Address', click: () => clipboard.writeText(cleanURL(p.linkURL)) },
      divider,
    )
  }
  if (p.mediaType === 'image') {
    if (webURL(p.srcURL))
      items.push(
        { label: 'Open Image in New Tab', click: open('foreground', p.srcURL) },
        { label: 'Save Image As…', click: () => guest.downloadURL(p.srcURL) },
        { label: 'Copy Image Address', click: () => clipboard.writeText(p.srcURL) },
      )
    items.push({ label: 'Copy Image', click: () => guest.copyImageAt(p.x, p.y) }, divider)
  }
  if (p.isEditable) {
    if (p.misspelledWord) {
      items.push(
        ...p.dictionarySuggestions
          .slice(0, 5)
          .map((text) => ({ label: text, click: () => guest.replaceMisspelling(text) })),
        {
          label: 'Add to Dictionary',
          click: () => guest.session.addWordToSpellCheckerDictionary(p.misspelledWord),
        },
        divider,
      )
    }
    items.push(
      { label: 'Undo', enabled: p.editFlags.canUndo, click: () => guest.undo() },
      { label: 'Redo', enabled: p.editFlags.canRedo, click: () => guest.redo() },
      divider,
      { label: 'Cut', enabled: p.editFlags.canCut, click: () => guest.cut() },
      { label: 'Copy', enabled: p.editFlags.canCopy, click: () => guest.copy() },
      { label: 'Paste', enabled: p.editFlags.canPaste, click: () => guest.paste() },
      { label: 'Select All', click: () => guest.selectAll() },
      divider,
    )
  } else if (p.selectionText) {
    const url = guest.getURL()
    if (ctx.store.data.settings.sharedQuotes && permitsQuote(url) && p.selectionText.trim())
      items.push({
        label: 'Share Quote',
        click: () => {
          if (!guest.isDestroyed() && guest.getURL() === url)
            send(ctx, 'context', {
              id: guest.id,
              action: 'quote',
              link: url,
              x: p.x,
              y: p.y,
              selection: p.selectionText.trim().slice(0, 8000),
            })
        },
      })
    items.push(
      { label: 'Copy', click: () => guest.copy() },
      {
        label: 'Search for “' + p.selectionText.slice(0, 42) + '”',
        click: () =>
          send(ctx, 'context', {
            id: guest.id,
            selection: p.selectionText,
            x: p.x,
            y: p.y,
            action: 'search',
          }),
      },
      divider,
    )
  }
  if (!items.length) {
    items.push(
      command('Back', 'back', referrer || guest.navigationHistory.canGoBack()),
      command('Forward', 'forward', guest.navigationHistory.canGoForward()),
      command('Reload', 'reload'),
      divider,
      command('Copy URL', 'copy'),
      command('Save As…', 'save'),
      command('Print…', 'print'),
      divider,
      command('Capture…', 'capture'),
      command('New Boost', 'boost'),
      divider,
      command('View Page Source', 'source'),
    )
  }
  items.push({ label: 'Inspect Element', click: () => guest.inspectElement(p.x, p.y) })
  const menu = Menu.buildFromTemplate(items)
  for (const entry of extensionMenu(guest, p)) menu.append(entry)
  menu.popup({ window: ctx.window })
}
