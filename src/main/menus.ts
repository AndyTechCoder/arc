import { copyPageLink } from './pageClipboard'
import { closeFocusedInspector } from './devTools'
import { appKit } from './appKit'
import { frameMenuActions, openLittleTab, openMenuLink, openSourceTab } from './childLinks'
import { macEditing, macSpeech } from './editMenu'
import { spaceMenuTitle } from '../shared/spaceMenu'
import { showSpaceImage, spaceImage } from './spaceIcon'
import { focusedHost } from './desktopFrame'
import { hostOfGuest, partition } from './windows'
import { actionEnabled, activeExtensionTab } from './extensionButtons'
import { closeFocusedExtensionPopup } from './extensionWindow'
import { focusedFrameState } from './fullscreen'
import {
  app,
  Menu,
  MenuItem,
  session,
  webContents,
  nativeImage,
  type MenuItemConstructorOptions as MenuEntry,
  type WebContents,
  type ContextMenuParams,
} from 'electron'
import { bindCommands, invokeCommand } from './extensionMenu'
import { extensionKeys, namedExtensionCommands } from '../shared/extensionActions'
import { currentExtensions, refreshWhenChanged } from './extensionIndex'
import { javascriptMenuItem } from './scripting/consent'
import { extensionMenu } from './extensions'
import {
  allowsPageCommand,
  pageCommands,
  selectionCommands,
  sidebarCommand,
} from '../shared/pageCommands'
import { accelerator, commandsById, menuShortcut } from '../shared/commands'
import { emailAddressToCopy } from '../shared/appLinks'
import { pageLabels, type PageCaption } from './pageLabels'
import { printableSelection, selectedWebAddress } from './menuSelection'
import { maxSelectionText, targetLanguage } from '../shared/languages'
import { permitsQuote, quoteURL } from '../shared/quotes'
import { MAX_PANES, hasArchive, hiddenSpaceHeader, profileFor, spaceById } from '../shared/workspace'
import { downloadAs } from './downloads'
import { mediaAction } from './pageMedia'
import { searchProvider, searchURL, webURL } from '../shared/urls'
import type { NativeMenuItem, MenuPosition, LinkMessage } from '../shared/bridge'
import { send, windows, type WindowContext } from './windows'

const mac = process.platform === 'darwin'
const divider: MenuEntry = { type: 'separator' }
let bound = currentExtensions()
let rebind: (() => void) | undefined
const extensionBindings = new Map<string, () => void>()

// A Cocoa key equivalent can bypass a hidden menu item (notably with
// Shift + a number). Consume it at the first responder when it gets that
// far, using the same binding and permission checks as the menu.
export function handleExtensionKey(
  ctx: WindowContext,
  event: Electron.Event,
  input: Electron.Input,
  key: string,
) {
  if (
    !extensionBindings.size ||
    ctx.captureKeys ||
    !key ||
    input.isComposing ||
    input.type !== 'keyDown'
  )
    return false
  const run = extensionBindings.get(key)
  if (!run || focusedBrowser() !== ctx || currentExtensions(ctx) !== bound) return false
  event.preventDefault()
  if (!input.isAutoRepeat) run()
  return true
}
function focusedBrowser() {
  const win = focusedHost()
  return win ? windows.get(win.webContents.id) : undefined
}

// The application menu is shared by every window. Keep only the fields
// printed by AppKit and replace its rows when that list changes. Tab
// activity, switching between Spaces and other edits just update checks.
function menuSpaces(ctx?: WindowContext) {
  return ctx?.options.mode === 'browser' ? ctx.store.data.spaces : []
}
let boundSpaces: Array<{ id: string; name: string; icon: string; accent: string }> = []

function sameSpaces(ctx: WindowContext) {
  const spaces = menuSpaces(ctx)
  return (
    spaces.length === boundSpaces.length &&
    spaces.every((space, index) => {
      const row = boundSpaces[index]
      return (
        row.id === space.id &&
        row.name === space.name &&
        row.icon === space.icon &&
        row.accent === space.theme.accent
      )
    })
  )
}

let focusUpdate: NodeJS.Immediate | undefined

// AppKit can signal focus before the new window reports that it is key.
// Focus and blur can also arrive in either order. Update immediately on
// activation and resolve the owner again after the last event in a handoff.
export function activateMenu(ctx?: WindowContext) {
  if (focusUpdate) clearImmediate(focusUpdate)
  focusUpdate = setImmediate(() => {
    focusUpdate = undefined
    const owner = focusedBrowser()
    if (owner) syncViewMenu(owner)
  })
  if (ctx) syncViewMenu(ctx)
}

export function syncViewMenu(ctx: WindowContext) {
  const menu = Menu.getApplicationMenu()
  const frame = menu && focusedFrameState(ctx)
  if (!menu || !frame || focusedBrowser() !== ctx) return
  const { fullscreen, floating } = frame
  if (rebind && (currentExtensions(ctx) !== bound || !sameSpaces(ctx))) return rebind()
  const { layout, paneCount = 0, menu: active, little } = ctx.state
  const { mode } = ctx.options
  const main = mode !== 'little' && mode !== 'settings'
  const browser = mode === 'browser'
  const space = spaceById(ctx.store.data, ctx.state.spaceId)
  const page = !!(paneCount || little)
  const peek = !!active?.peek
  const command = (id: string, enabled: boolean, label?: string, visible?: boolean) => {
    const item = menu.getMenuItemById(id)
    if (!item) return
    if (item.enabled !== enabled) item.enabled = enabled
    if (label && item.label !== label) item.label = label
    if (visible !== undefined && item.visible !== visible) item.visible = visible
  }
  const check = (id: string, value: boolean) => {
    const item = menu.getMenuItemById(id)
    if (item && item.checked !== value) item.checked = value
  }
  const fixedToolbar = fullscreen && layout.sidebarHidden
  command(
    'toolbar',
    main && paneCount < 2 && !fixedToolbar,
    layout.toolbar || fixedToolbar ? 'Hide Toolbar' : 'Show Toolbar',
  )
  command('sidebar', main, sidebarCommand(layout.sidebarHidden, active?.mediaSidebar))
  const collapsed = layout.collapsed[space.id] ?? space.collapsed
  const pinnedSection = browser && !!space.pinned.length && !hiddenSpaceHeader(ctx.store.data, space)
  command('expandPins', pinnedSection && collapsed)
  command('collapsePins', pinnedSection && !collapsed)
  command('newProfile', browser)
  command('importEasels', browser)
  command('switchArc', browser)
  const actions = selectionCommands(active, page)
  const close = actions.close.enabled || mode === 'settings'
  command('close', close, actions.close.title, close)
  command('pin', browser && actions.pin.enabled, actions.pin.title)
  command(
    'copy',
    !!active?.copyFromBar || actions.copy.enabled,
    active?.copyFromBar ? 'Copy URL' : actions.copy.title,
  )
  command('markdown', actions.markdown.enabled, actions.markdown.title)
  command('quote', actions.quote.enabled)
  const targetId = little ? ctx.littleTarget : browser && peek ? active?.peekTarget : undefined
  const target = targetId && ctx.store.data.spaces.find((s) => s.id === targetId)
  command('moveHere', !!(little || peek), 'Open in ' + (target || space).name, !!(little || peek))
  showSpaceImage(menu.getMenuItemById('moveHere'), little || peek ? (target || space).icon : undefined)
  command('reveal', main && page)
  command('newFolder', browser, actions.newFolder.title)
  command('clearToday', main && space.today.length > 0)
  command(
    'resetSpace',
    browser && (space.pinned.length > 0 || !!profileFor(ctx.store.data, space).favorites.length),
  )
  for (const id of pageCommands) {
    const label =
      id === 'devMode'
        ? 'Turn ' + (active?.developer ? 'off' : 'on') + ' Developer Mode for this site'
        : undefined
    command(id, allowsPageCommand(id, active), label)
  }
  const library = active?.library
  command('library', true, library ? 'Close Library' : 'Open Library')
  for (const [id, label] of [
    ['archive', 'Archive'],
    ['downloads', 'Downloads'],
    ['documents', 'Easels & Notes'],
    ['media', 'Media'],
    ['boosts', 'Boosts'],
  ])
    command(id, true, library === id ? 'Hide ' + label : 'View ' + label + '…')
  command('clearArchive', hasArchive(ctx.store.data, profileFor(ctx.store.data, space, ctx.options).id))
  // Share remains available in an empty Space. With no address to share
  // the Mac command quietly returns.
  command('share', main || little != null)
  for (const id of ['split', 'vertical']) command(id, main && paneCount > 0 && paneCount < MAX_PANES)
  for (const id of ['removePane', 'separate', 'expandPane']) command(id, main && paneCount > 1)
  for (const id of ['theme', 'editSpace', 'profile', 'newSpace', 'previousSpace', 'nextSpace'])
    command(id, browser)
  // Electron's native radio setter selects the receiver even for false.
  // Selecting just the desired row clears the others as a group.
  check(ctx.store.data.settings.appearance, true)
  const position = browser ? boundSpaces.findIndex((s) => s.id === space.id) : -1
  if (position !== -1) check('space:' + (position + 1), true)
  command('fullscreen', mode !== 'settings', fullscreen ? 'Exit Full Screen' : 'Enter Full Screen')
  command('stayOnTop', mode !== 'settings')
  check('stayOnTop', floating)
  if (mac) {
    const profile = profileFor(ctx.store.data, space, ctx.options)
    check('spellcheck', profile.spellcheck ?? ctx.store.data.settings.spellcheck)
    command('spellcheck', ctx.store.data.onboarded)
  }
}
export function windowAction(ctx: WindowContext, action: string) {
  const win = ctx.window
  if (win.isDestroyed() || !win.isFocused()) return
  if (action === 'minimize') win.minimize()
  else if (action === 'hideArc' && mac) app.hide()
  else if (action === 'hideOthers' && mac) Menu.sendActionToFirstResponder('hideOtherApplications:')
  else if (action === 'pasteMatch') {
    const target = webContents.getFocusedWebContents()
    if (target && (target === win.webContents || hostOfGuest(target) === win.webContents))
      target.pasteAndMatchStyle()
  }
}

export function installMenu(
  show: () => WindowContext,
  keys: Record<string, string>,
  showUpdates: () => void,
) {
  const invoke = (id: string) => {
    if (id === 'checkUpdates') return showUpdates()
    const win = focusedHost()
    const ctx = win && windows.get(win.webContents.id)
    if (id === 'close' || id === 'closeWindow') {
      // Never activate a background browser to close one of its tabs.
      if (!ctx) {
        if (!closeFocusedInspector(webContents)) win?.close()
        return
      }
      if (ctx.options.mode === 'settings') return ctx.window.close()
    }
    send(ctx ?? show(), 'command', id)
  }
  const cmd = (id: string, title?: string): MenuEntry => ({
    id,
    label: title ?? commandsById.get(id)?.title ?? id,
    accelerator: menuShortcut(id, keys, mac),
    click: () => invoke(id),
  })
  const windowItem = (id: string, title: string): MenuEntry => ({
    ...cmd(id, title),
    click: () => {
      const ctx = focusedBrowser()
      if (ctx) windowAction(ctx, id)
    },
  })
  const actions = (...ids: string[]) => ids.map((id) => (id === '-' ? divider : cmd(id)))
  const browser = focusedBrowser()
  bound = currentExtensions(browser)
  boundSpaces = menuSpaces(browser).map(({ id, name, icon, theme }) => ({
    id,
    name,
    icon,
    accent: theme.accent,
  }))
  const spaceRows = boundSpaces.map(({ id, name, icon, accent }, index): MenuEntry => {
    const slot = 'space:' + (index + 1)
    return {
      id: slot,
      label: spaceMenuTitle(name).replaceAll('&', '&&'),
      type: 'radio',
      checked: browser?.state.spaceId === id,
      icon: spaceImage(icon, accent),
      accelerator: index < 9 ? menuShortcut(slot, keys, mac) : undefined,
      click: () => {
        // A second window can reorder or remove a Space during tracking.
        // The key belongs to a position, the chosen menu row to its Space.
        const ctx = focusedBrowser()
        if (ctx?.options.mode === 'browser' && ctx.store.data.spaces.some((s) => s.id === id))
          send(ctx, 'command', 'space:id:' + id)
      },
    }
  })
  rebind = () => installMenu(show, keys, showUpdates)
  refreshWhenChanged(() => {
    const active = focusedBrowser()
    if (active) syncViewMenu(active)
  })
  const prefs =
    browser &&
    profileFor(browser.store.data, spaceById(browser.store.data, browser.state.spaceId), browser.options)
  const suggested = extensionKeys(bound, keys, mac, prefs?.extensionShortcuts)
  if (browser && prefs) bindCommands(browser, prefs.id, bound, suggested)
  extensionBindings.clear()
  const namedCommands: MenuEntry[] = []
  const nativeExtensions = bound.map((ext): MenuEntry => {
    if (prefs)
      for (const command of namedExtensionCommands(ext)) {
        const stroke = suggested.get(command.id)
        if (stroke) {
          const click = () => {
            const ctx = focusedBrowser()
            if (ctx && currentExtensions(ctx).includes(ext))
              invokeCommand(ctx, prefs.id, ext, command.name)
          }
          extensionBindings.set(stroke, click)
          namedCommands.push({
            id: 'extension-command:' + command.id,
            label: command.description.replaceAll('&', '&&'),
            visible: false,
            acceleratorWorksWhenHidden: true,
            accelerator: accelerator(stroke, mac),
            click,
          })
        }
      }
    const key = suggested.get(ext.id)
    const click = () => {
      if (!prefs || closeFocusedExtensionPopup(ext.id, prefs.id)) return
      const ctx = focusedBrowser()
      if (!ctx || !currentExtensions(ctx).includes(ext)) return
      // An extension can enable itself while the renderer is waiting for
      // its list. A disabled click must never become a future activation.
      const ses = session.fromPartition(partition(prefs.id, false))
      const guestId = activeExtensionTab(ses, ctx)?.id
      if (ext.action && !actionEnabled(ses, ext.id, guestId)) return
      send(ctx, 'extensionAction', {
        id: ext.id,
        profileId: prefs.id,
        pageId: ctx.state.activePageId,
        guestId,
      })
    }
    if (key) extensionBindings.set(key, click)
    const icon = ext.icon && nativeImage.createFromDataURL(ext.icon)
    return {
      id: 'extension:' + ext.id,
      label: ext.name.replaceAll('&', '&&'),
      icon: icon && !icon.isEmpty() ? icon.resize({ width: 16, height: 16 }) : undefined,
      accelerator: key ? accelerator(key, mac) : undefined,
      click,
    }
  })
  const template: MenuEntry[] = [
    {
      label: 'Arc',
      submenu: [
        ...actions('about', '-'),
        cmd('settings', 'Settings…'),
        cmd('shareArc', 'Share Arc'),
        cmd('defaultBrowser', 'Set as Default Browser'),
        ...actions('-', 'switchArc', 'import', 'export', 'checkUpdates', '-'),
        cmd('privacy', 'Privacy Policy'),
        divider,
        ...(mac
          ? [
              // Let the native module register a single Services menu after
              // AppKit has installed this tree. Keep Electron's role fallback
              // on machines that cannot build or load the module.
              appKit?.editMenu
                ? { id: 'appServices', label: 'Services', submenu: [] }
                : { role: 'services' as const, label: 'Services' },
              divider,
              windowItem('hideArc', 'Hide Arc'),
              windowItem('hideOthers', 'Hide Other Windows'),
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
        cmd('newTab', 'New Tab…'),
        ...actions(
          'newWindow',
          'blank',
          'incognito',
          'little',
          'reopen',
          '-',
          'location',
          '-',
          'newProfile',
          'newEasel',
        ),
        // The Mac menu keeps Notes' keys registered after hiding the rows.
        ...['newNote', 'noteSplit', 'boost'].map((id) => ({ ...cmd(id), visible: false })),
        ...actions('-', 'closeWindow'),
        cmd('close', 'Close Tab'),
        ...actions('-', 'share', 'capture', 'captureFull', 'portrait'),
        cmd('save', 'Save Page As'),
        cmd('print', 'Print'),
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
        windowItem('pasteMatch', 'Paste and Match Style'),
        { role: 'delete' },
        { role: 'selectAll' },
        divider,
        {
          label: 'Find',
          submenu: [
            cmd('find', 'Find…'),
            { ...cmd('findReplace', 'Find and Replace'), enabled: false },
            ...actions('findNext', 'findPrev', 'findSelection', 'jumpSelection'),
          ],
        },
        ...(mac ? macEditing(() => invoke('edit:spellcheck')) : []),
      ],
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Appearance',
          submenu: [
            { label: 'Websites, Easels, and Notes will use:', enabled: false },
            ...['auto', 'light', 'dark'].map((id, index) => ({
              ...cmd(id, ['Automatic', 'Light', 'Dark'][index]),
              type: 'radio' as const,
            })),
          ],
        },
        divider,
        ...actions('sidebar', 'toolbar'),
        cmd('expandPins', 'Expand Pinned Tabs'),
        cmd('collapsePins', 'Collapse Pinned Tabs'),
        ...actions(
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
          'cast',
          '-',
        ),
        {
          label: 'Developer',
          submenu: [
            ...actions('source', 'devtools', 'inspect'),
            cmd('console', 'JavaScript Console'),
            cmd('network', 'Network Inspector'),
            cmd('devMode'),
            ...(mac ? [divider, javascriptMenuItem()] : []),
          ],
        },
        divider,
        cmd('fullscreen'),
      ],
    },
    {
      label: 'Spaces',
      submenu: [
        ...actions('newSpace', 'theme', 'editSpace', 'profile', '-', 'nextSpace', 'previousSpace', '-'),
        ...spaceRows,
        ...(spaceRows.length ? [divider] : []),
        cmd('manageSpaces'),
      ],
    },
    {
      label: 'Tabs',
      submenu: [
        { ...cmd('newTab', 'New Tab…'), id: 'tabsNewTab' },
        { ...cmd('gptMessage'), visible: false, acceleratorWorksWhenHidden: true },
        cmd('pin', 'Pin Tab'),
        { ...cmd('moveHere'), visible: false },
        cmd('newFolder'),
        ...actions('-', 'nextTab', 'previousTab'),
        { ...cmd('reveal'), accelerator: keys.reveal ? menuShortcut('reveal', keys, mac) : undefined },
        divider,
        cmd('clearToday', 'Clear Today'),
        cmd('resetSpace', 'Reset all tabs in this Space'),
      ],
    },
    { label: 'Archive', submenu: actions('back', 'forward', '-', 'history', 'archive', 'clearArchive') },
    {
      label: 'Extensions',
      submenu: [
        ...nativeExtensions,
        ...namedCommands,
        ...(nativeExtensions.length ? [divider] : []),
        cmd('pictureInPicture', 'Picture in Picture'),
        divider,
        ...actions('openExtensions', 'addExtension', 'extensions'),
      ],
    },
    {
      label: 'Window',
      role: 'window',
      submenu: [
        windowItem('minimize', 'Minimize Window'),
        { role: 'zoom' },
        { ...cmd('stayOnTop'), type: 'checkbox' },
        divider,
        ...actions('library', 'downloads', 'documents', 'media', 'boosts'),
        divider,
        ...(mac ? [{ role: 'front' as const }] : [cmd('newWindow')]),
      ],
    },
    {
      label: 'Help',
      role: 'help',
      submenu: [
        ...actions(
          'help',
          'shortcuts',
          'releaseNotes',
          'contact',
          'helpCenter',
          '-',
          'restoreData',
          'importEasels',
          'exportNotes',
        ),
        { label: 'Troubleshooting', submenu: actions('taskManager', 'revealData', 'copyInfo') },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  appKit?.editMenu()
  const win = focusedHost()
  const focused = win && windows.get(win.webContents.id)
  if (focused) syncViewMenu(focused)
}

export function nativeMenu(ctx: WindowContext, items: NativeMenuItem[], point?: MenuPosition) {
  return utilityMenu(ctx.window, items, point)
}

function menuSymbol(item: NativeMenuItem) {
  if (item.icon !== 'pullRequest' || !appKit?.symbolImage) return
  const png = appKit.symbolImage('arrow.triangle.branch', 13, 1, 2)
  if (!png) return
  const icon = nativeImage.createFromBuffer(png, { scaleFactor: 2 })
  if (icon.isEmpty()) return
  icon.setTemplateImage(true)
  return icon
}

export function utilityMenu(window: Electron.BaseWindow, items: NativeMenuItem[], point?: MenuPosition) {
  return new Promise<string | null>((resolve) => {
    const convert = (item: NativeMenuItem): MenuEntry => {
      if (!item.label) return divider
      if (mac && item.shareURL && webURL(item.shareURL)) {
        return { label: item.label, role: 'shareMenu', sharingItem: { urls: [item.shareURL] } }
      }
      return {
        label: item.label.replace(/&/g, '&&'),
        icon: menuSymbol(item),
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
      window,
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
  fill?: MenuEntry,
  peek = false,
) {
  const items: MenuEntry[] = []
  const action = (id: string) => () => send(ctx, 'command', id)
  const open =
    (where: LinkMessage['where'], url = p.linkURL) =>
    () => {
      if (url === p.linkURL && openMenuLink(ctx, guest, p, where)) return
      if (where === 'background' && openLittleTab(ctx, url)) return
      send(ctx, 'link', { where, url, id: guest.id })
    }
  const locale = app.getLocale()
  const { text: caption, language } = pageLabels(locale)
  const command = (label: PageCaption, id: string, enabled = true): MenuEntry => ({
    label: caption(label),
    click: action(id),
    enabled,
  })
  const url = guest.getURL()
  const operate = mediaAction(ctx, guest, p)
  const link = webURL(p.linkURL)
  const email = emailAddressToCopy(p.linkURL)
  const isLink = !!(link || email)
  const source = webURL(p.srcURL)
  const profile = profileFor(ctx.store.data, spaceById(ctx.store.data, ctx.state.spaceId), ctx.options)
  const engine = searchProvider(profile)
  const selection = p.selectionText.trim()
  const targetCode = targetLanguage(ctx.store.data.settings, locale, profile)
  const targetName = language(targetCode)
  const main = guest.mainFrame
  const translatePage: MenuEntry = {
    label: caption('Translate to $1', targetName),
    enabled: !!webURL(url),
    click: () => {
      if (!guest.isDestroyed() && guest.getURL() === url && !main.detached && guest.mainFrame === main)
        send(ctx, 'context', { id: guest.id, link: url, action: 'translate', target: targetCode })
    },
  }
  // Some platforms leave the link outside the DOM selection on a
  // secondary click. Use Chromium's hit-tested text for the link actions.
  const linkedText = isLink && p.mediaType === 'none' ? p.linkText.trim() : ''
  const selected = selection || linkedText
  const short = printableSelection(selected)
  const address = selectedWebAddress(selected)
  const result = address ?? searchURL(selected.slice(0, 8000), profile)
  const selectionAction: MenuEntry = {
    label: address
      ? caption('Go to $1', short)
      : caption('Search $1 for "$2"', engine?.name ?? 'the web', short),
    enabled: !!result,
    click: result ? open('foreground', result) : undefined,
  }
  const print: MenuEntry = { label: caption('Print…'), click: () => guest.print() }
  if (link) {
    items.push(
      { label: caption('Open Link in New Tab'), click: open('background') },
      { label: caption('Open Link in New Window'), click: open('window') },
      ...(ctx.options.mode !== 'little' && !peek
        ? [{ label: 'Open Link in Split View', click: open('split') }]
        : []),
      { label: 'Open Link in Little Arc', click: open('little') },
      { label: caption('Open Link in Incognito Window'), click: open('private') },
      divider,
      { label: caption('Save Link As…'), click: () => downloadAs(guest, p.linkURL) },
      {
        label: caption('Copy Link Address'),
        click: () => copyPageLink(ctx, guest, p.linkURL, 'Link copied'),
      },
    )
  } else if (email) {
    items.push({ label: caption('Copy Email Address'), click: () => copyPageLink(ctx, guest, email) })
  }
  if (isLink) {
    if (p.menuSourceType === 'touch' && p.mediaType !== 'image' && p.linkText)
      items.push({ label: caption('Copy Link Text'), click: () => copyPageLink(ctx, guest, p.linkText) })
    items.push(divider)
  }
  if (p.mediaType === 'image' || p.mediaType === 'canvas') {
    if (source)
      items.push({ label: caption('Open Image in New Tab'), click: open('background', p.srcURL) })
    items.push(
      {
        label: caption('Save Image As…'),
        enabled: !!source || p.hasImageContents,
        click: source ? () => downloadAs(guest, p.srcURL) : operate('saveImage'),
      },
      { label: 'Capture Image…', enabled: p.hasImageContents, click: operate('capture') },
      { label: caption('Copy Image'), enabled: p.hasImageContents, click: operate('copyImage') },
    )
    if (source) {
      items.push({
        label: caption('Copy Image Address'),
        click: () => copyPageLink(ctx, guest, p.srcURL),
      })
      if (engine?.site === undefined && engine?.name === 'Google')
        items.push({
          label: caption('Search $1 for Image', 'Google'),
          click: open(
            'foreground',
            'https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(p.srcURL),
          ),
        })
    }
    items.push(divider)
  } else if (p.mediaType === 'video' || p.mediaType === 'audio') {
    const video = p.mediaType === 'video'
    const f = p.mediaFlags
    items.push(
      {
        label: caption('Loop'),
        type: 'checkbox',
        checked: f.isLooping,
        enabled: f.canLoop,
        click: operate('loop'),
      },
      {
        label: caption('Show all controls'),
        type: 'checkbox',
        checked: f.isControlsVisible,
        enabled: f.canToggleControls,
        click: operate('controls'),
      },
      divider,
      {
        label: caption(video ? 'Open Video in New Tab' : 'Open Audio in New Tab'),
        enabled: !!source,
        click: open('background', p.srcURL),
      },
    )
    if (video)
      items.push({
        label: caption('Save Video Frame As…'),
        enabled: !f.inError,
        click: operate('saveFrame'),
      })
    items.push({
      label: caption(video ? 'Save Video As…' : 'Save Audio As…'),
      enabled: !!source && f.canSave,
      click: () => downloadAs(guest, p.srcURL),
    })
    if (video)
      items.push({
        label: caption('Copy Video Frame'),
        enabled: !f.inError,
        click: operate('copyFrame'),
      })
    items.push({
      label: caption(video ? 'Copy Video Address' : 'Copy Audio Address'),
      enabled: !!source,
      click: () => copyPageLink(ctx, guest, p.srcURL),
    })
    if (video)
      items.push(
        {
          label: caption('Picture-in-Picture'),
          type: 'checkbox',
          enabled: f.canShowPictureInPicture,
          checked: f.isShowingPictureInPicture,
          click: operate('pip'),
        },
        command('Cast…', 'cast'),
      )
    items.push(divider)
  }
  if (p.isEditable) {
    if (p.misspelledWord) {
      items.push(
        ...p.dictionarySuggestions.slice(0, 5).map((text) => ({
          label: text.replaceAll('&', '&&'),
          click: () => guest.replaceMisspelling(text),
        })),
        {
          label: caption('Add to Dictionary'),
          click: () => guest.session.addWordToSpellCheckerDictionary(p.misspelledWord),
        },
        divider,
      )
    }
    if ((mac || process.platform === 'win32') && app.isEmojiPanelSupported())
      items.push({ label: caption('Emoji and symbols'), click: () => app.showEmojiPanel() }, divider)
    items.push(
      ...(fill ? [fill, divider] : []),
      { label: caption('Undo'), enabled: p.editFlags.canUndo, click: () => guest.undo() },
      { label: caption('Redo'), enabled: p.editFlags.canRedo, click: () => guest.redo() },
      divider,
      { label: caption('Cut'), enabled: p.editFlags.canCut, click: () => guest.cut() },
      { label: caption('Copy'), enabled: p.editFlags.canCopy, click: () => guest.copy() },
      { label: caption('Paste'), enabled: p.editFlags.canPaste, click: () => guest.paste() },
      {
        label: caption('Paste and Match Style'),
        enabled: p.editFlags.canPaste,
        click: () => guest.pasteAndMatchStyle(),
      },
      {
        label: caption('Select All'),
        enabled: p.editFlags.canSelectAll,
        click: () => guest.selectAll(),
      },
      divider,
      command('Language Settings', 'settings:Advanced/Languages'),
      {
        label: caption('Writing direction'),
        submenu: [
          { label: caption('Default'), click: operate('auto') },
          { label: caption('Left to right'), click: operate('ltr') },
          { label: caption('Right to left'), click: operate('rtl') },
        ],
      },
      divider,
    )
  } else if (selected) {
    if (!isLink) {
      if (mac)
        items.push(
          { label: caption("Look up '$1'", short), click: () => guest.showDefinitionForSelection() },
          divider,
        )
      items.push(selectionAction)
    }
    items.push({
      label: caption('Copy'),
      click: () => (selection ? guest.copy() : copyPageLink(ctx, guest, linkedText)),
    })
    const target = quoteURL(url, selected)
    if (target)
      items.push({
        label: caption('Copy link to highlight'),
        click: () => copyPageLink(ctx, guest, target, 'Link copied to highlight'),
      })
    if (isLink && (!address || address !== link?.href)) items.push(selectionAction)
    // Only the native selection can open the translation panel. Link
    // labels, form controls and editable text have separate menu paths.
    if (
      selection &&
      p.formControlType === 'none' &&
      p.mediaType === 'none' &&
      webURL(url) &&
      /\p{L}/u.test(selection)
    ) {
      const frame = p.frame
      if (selection.length > maxSelectionText) items.push(translatePage)
      else if (frame && webURL(frame.url))
        items.push({
          label: caption('Translate Selection to $1', targetName),
          click: () => {
            if (
              guest.isDestroyed() ||
              guest.getURL() !== url ||
              main.detached ||
              frame.detached ||
              !webURL(frame.url) ||
              guest.mainFrame !== main
            )
              return
            send(ctx, 'context', {
              id: guest.id,
              link: url,
              action: 'translateSelection',
              text: selection,
              target: targetCode,
            })
          },
        })
    }
    if (selection && ctx.store.data.settings.sharedQuotes && permitsQuote(url))
      items.push({
        label: 'Share Quote',
        click: () => {
          if (!guest.isDestroyed() && guest.getURL() === url)
            send(ctx, 'context', { id: guest.id, action: 'quote', link: url })
        },
      })
    items.push(print, divider)
  }
  const plainPage = !items.length
  if (plainPage) {
    items.push(
      command('Back', 'back', referrer || guest.navigationHistory.canGoBack()),
      command('Forward', 'forward', guest.navigationHistory.canGoForward()),
      command('Reload', 'reload'),
      divider,
      command('Save As…', 'save'),
      print,
      command('Cast…', 'cast'),
      translatePage,
      divider,
    )
  }
  // buildFromTemplate discards a trailing separator. The extension and
  // developer groups are appended as native MenuItems after this point.
  const separate = items.at(-1)?.type === 'separator'
  if (separate) items.pop()
  const menu = Menu.buildFromTemplate(items)
  if (separate) menu.append(new MenuItem(divider))
  const extensions = extensionMenu(guest, p)
  for (const entry of extensions) menu.append(entry)
  if (extensions.length) menu.append(new MenuItem(divider))
  if (plainPage && p.frame !== main) {
    const frame = frameMenuActions(ctx, guest, p)
    if (frame) {
      menu.append(new MenuItem({ label: caption('View Frame Source'), click: frame.source }))
      menu.append(new MenuItem({ label: caption('Reload Frame'), click: frame.reload }))
    }
  } else if (plainPage && webURL(url))
    menu.append(
      new MenuItem({
        label: caption('View Page Source'),
        click: () => openSourceTab(ctx, guest, url),
      }),
    )
  menu.append(new MenuItem({ label: caption('Inspect'), click: operate('inspect') }))
  // Link text can supply the Copy and Search commands without there
  // being an actual selection for macOS to speak or edit.
  if (mac && selection && p.mediaType === 'none' && p.formControlType !== 'input-password') {
    menu.append(new MenuItem(divider))
    menu.append(new MenuItem(macSpeech()))
    if (appKit?.writingToolsAvailable?.()) {
      menu.append(
        new MenuItem({
          label: 'Writing Tools…',
          click: () => {
            if (
              !guest.isDestroyed() &&
              guest.isFocused() &&
              guest.getURL() === url &&
              !main.detached &&
              guest.mainFrame === main &&
              appKit?.writingToolsAvailable?.()
            )
              Menu.sendActionToFirstResponder('showWritingTools:')
          },
        }),
      )
    }
  }
  menu.popup({ window: ctx.window })
}
