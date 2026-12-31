import { shortcutCode } from '../shared/shortcutCode'
import { whenExtensionUnloads } from './extensionEvents'
import { watchExtensionView } from './extensionViews'
import { actionEnabled, activeExtensionTab } from './extensionButtons'
import {
  extensionCaller,
  extensionHost,
  handleBrowserRequest,
  selectedExtensionProfile,
} from './extensionHost'
import { BrowserWindow, Menu, screen, webContents, type Session } from 'electron'
import { accelerator, keyStroke } from '../shared/commands'
import type { ExtensionInfo, Requests } from '../shared/bridge'
import { markExtensionSettings, sheetActive } from './sheets'
import { panelController } from './extensionPanels'
import { extensionPage } from '../shared/extensionPanel'
import { extensionPosition } from '../shared/extensionActions'
import { webURL } from '../shared/urls'
import { hostOfGuest, send, windows, type WindowContext } from './windows'

const openPopups = new WeakMap<
  Electron.BaseWindow,
  { win: BrowserWindow; id: string; profileId: string }
>()
const openOptions = new WeakMap<Session, Map<string, BrowserWindow>>()

const questions = new WeakSet<Electron.BaseWindow>()

// A toolbar popup can be the key window when its extension asks for
// permission. Only that popup or its focused browser may be the parent.
export function extensionQuestionOwner(ctx: WindowContext, id: string) {
  const parent = ctx.window
  if (parent.isDestroyed()) return
  const popup = openPopups.get(parent)
  if (popup?.id === id && !popup.win.isDestroyed() && popup.win.isFocused() && popup.win.isVisible())
    return popup.win
  if (!popup && parent.isFocused()) return parent
  return
}

export async function withExtensionQuestion<T>(win: Electron.BaseWindow, ask: () => Promise<T>) {
  questions.add(win)
  try {
    return await ask()
  } finally {
    questions.delete(win)
  }
}

// While the popup owns the keyboard there is no focused browser page.
// Only the same action, in this Profile, toggles the popup back off.
export function closeFocusedExtensionPopup(id: string, profileId: string) {
  const win = BrowserWindow.getFocusedWindow()
  const parent = win?.getParentWindow()
  if (!win || !parent) return false
  const current = openPopups.get(parent)
  if (current?.win !== win || current.id !== id || current.profileId !== profileId) return false
  win.close()
  return true
}

function watchPopup(ctx: WindowContext, win: BrowserWindow, id: string, profileId: string) {
  const parent = ctx.window
  const opener = activeExtensionTab(win.webContents.session, ctx)?.id
  const old = openPopups.get(parent)?.win
  openPopups.set(parent, { win, id, profileId })
  if (old && old !== win && !old.isDestroyed()) old.destroy()
  let activated = win.isFocused()
  win.once('focus', () => {
    activated = true
  })
  win.once('closed', () => {
    if (openPopups.get(parent)?.win !== win) return
    openPopups.delete(parent)
    if (!activated || opener === undefined || parent.isDestroyed()) return
    // The OS may restore the first visible child (the tab underneath
    // Peek, or the left split). Focus can arrive on either side of
    // 'closed'. Never activate a background window or keep a pending
    // request around for an unrelated switch back to the browser.
    const restore = () => {
      if (!openPopups.has(parent)) send(ctx, 'extensionDismissed', opener)
    }
    if (parent.isFocused()) return restore()
    parent.once('focus', restore)
    setTimeout(() => parent.off('focus', restore), 300).unref()
  })
  win.on('blur', () => {
    // Keep the guard until the mouse-down which caused the focus
    // transition has passed through the opener's native event queue.
    setImmediate(() => {
      if (
        !win.isDestroyed() &&
        !questions.has(win) &&
        !win.isFocused() &&
        !win.webContents.isDevToolsOpened()
      )
        win.destroy()
    })
  })
}

// Applied to the browser surface and to each independently rendered page.
// On platforms which send the click to the previously inactive window,
// returning to the opener should only dismiss the extension.
export function dismissExtensionPopup(
  parent: Electron.BaseWindow,
  event: Electron.Event,
  input: Electron.MouseInputEvent | Electron.Input,
) {
  if (input.type !== 'mouseDown' && input.type !== 'keyDown') return false
  const popup = openPopups.get(parent)?.win
  if (!popup || popup.isDestroyed() || popup.webContents.isDevToolsOpened()) return false
  // A slow subresource can hold the action open in an invisible
  // window. Continuing in the browser cancels only the pending popup,
  // leaving the first press and the page's text selection intact.
  if (!popup.isVisible()) {
    if (
      input.type === 'mouseDown' ||
      (input.type === 'keyDown' &&
        !input.isAutoRepeat &&
        !['Control', 'Meta', 'Shift', 'Alt'].includes(input.key))
    )
      popup.destroy()
    return false
  }
  if (input.type !== 'mouseDown') return false
  event.preventDefault()
  popup.destroy()
  if (!parent.isDestroyed() && parent.isVisible() && !parent.isFocused()) parent.focus()
  return true
}

// Use the same titled, movable window as a toolbar click. The library's
// default openPopup toggles a frameless panel and resolves before it loads.
export function bindActionPopups(ses: Session, profileId: string) {
  handleBrowserRequest(ses, 'browserAction.openPopup', (_original, event, options) => {
    const ext = extensionCaller(event)
    const { id } = ext
    const windowId = (options as { windowId?: unknown })?.windowId
    const current = windowId === undefined || windowId === -2
    if (!current && !Number.isSafeInteger(windowId)) throw Error('Invalid window ID.')
    // An extension's own options window is an auxiliary of the browser
    // it was opened from. It cannot target a different inactive browser.
    const focused = (ctx: WindowContext) => {
      if (!selectedExtensionProfile(ctx, profileId)) return false
      if (ctx.window.isFocused()) return true
      const settings = openOptions.get(ses)?.get(id)
      return (
        !!settings &&
        !settings.isDestroyed() &&
        settings.isFocused() &&
        settings.getParentWindow() === ctx.window
      )
    }
    const ctx = [...windows.values()].find((c) => focused(c) && (current || c.window.id === windowId))
    if (!ctx) throw Error('No active window in this Profile.')
    if (openPopups.has(ctx.window)) throw Error('An extension popup is already open.')
    const tab = activeExtensionTab(ses, ctx)
    if (!tab || !actionEnabled(ses, id, tab.id, false))
      throw Error('The extension action is disabled on this tab.')
    const action = extensionHost(ses)?.api?.browserAction?.actionMap.get(id)
    const popup = action?.tabs[tab.id]?.popup ?? action?.popup
    if (!popup) throw Error('The extension has no popup.')
    const tabId = tab.id
    return extensionWindow(
      ctx,
      ses,
      ext,
      { op: 'open', profileId, id, tabId, popup },
      () => focused(ctx) && activeExtensionTab(ses, ctx) === tab && actionEnabled(ses, id, tabId, false),
    )
  })
}

// A click dispatched to the host without a popup may acquire one before
// activation. Reuse that window without starting the extension twice.
export function positionActionPopup(
  profileId: string,
  popup: {
    parent?: Electron.BaseWindow
    browserWindow?: BrowserWindow
    extensionId: string
    whenReady: () => Promise<void>
  },
) {
  const win = popup.browserWindow
  const ctx = [...windows.values()].find((candidate) => candidate.window === popup.parent)
  if (!ctx || ctx.window.isDestroyed() || !win || win.isDestroyed()) return
  void presentExtension(ctx, win, popup.extensionId, profileId, true, () => popup.whenReady()).catch(
    () => {
      if (!win.isDestroyed()) win.destroy()
    },
  )
}

export async function extensionWindow(
  ctx: WindowContext,
  ses: Session,
  item: Pick<ExtensionInfo, 'id' | 'name' | 'popup' | 'options'>,
  request: Requests['extensions'][0],
  canShow?: () => boolean,
) {
  const { op, tabId } = request
  const popup = op === 'open'
  const path = popup ? (request.popup ?? item.popup) : item.options
  if (!path || (popup && !actionEnabled(ses, item.id, tabId))) return
  if (tabId !== undefined) {
    const guest = webContents.fromId(tabId)
    if (
      !guest ||
      guest.isDestroyed() ||
      guest.session !== ses ||
      hostOfGuest(guest) !== ctx.window.webContents
    )
      throw Error('The extension’s tab is no longer available.')
  }
  const url = new URL(path, 'chrome-extension://' + item.id + '/')
  if (!extensionPage(item.id, url)) throw Error('Unsupported extension URL')
  const parent = ctx.window
  if (parent.isDestroyed()) return
  let options = openOptions.get(ses)
  if (!options) {
    options = new Map()
    openOptions.set(ses, options)
  }
  if (!popup) {
    if (sheetActive(ctx)) return
    const previous = options.get(item.id)
    if (previous && !previous.isDestroyed()) {
      // A second browser can reuse this Profile’s existing editor.
      // Check the window it is attached to as well as the caller.
      const attached = previous.getParentWindow()
      if ([...windows.values()].some((owner) => owner.window === attached && sheetActive(owner))) return
      previous.show()
      previous.focus()
      return
    }
  }
  const win = new BrowserWindow({
    show: false,
    title: popup && process.platform === 'darwin' ? ' ' : item.name,
    width: popup ? 472 : 760,
    height: popup ? 380 : 620,
    resizable: !popup,
    maximizable: !popup,
    minimizable: !popup,
    fullscreenable: !popup,
    parent,
    autoHideMenuBar: true,
    webPreferences: {
      session: ses,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      enablePreferredSizeMode: popup,
      webSecurity: true,
    },
  })
  if (!popup) {
    markExtensionSettings(win)
    options.set(item.id, win)
  }
  return presentExtension(
    ctx,
    win,
    item.id,
    request.profileId,
    popup,
    () => win.loadURL(url.href),
    canShow,
  )
}

async function presentExtension(
  ctx: WindowContext,
  win: BrowserWindow,
  id: string,
  profileId: string,
  popup: boolean,
  load: () => Promise<void>,
  canShow?: () => boolean,
) {
  const parent = ctx.window
  const wc = win.webContents
  watchExtensionView(ctx.shared, profileId, id, wc, popup ? 'popup' : 'options', () => win)
  const ses = wc.session
  const options = openOptions.get(ses)
  const panel = panelController(ses)
  wc.on('before-mouse-event', (_e, input) => {
    if (input.type === 'mouseDown' && win.isFocused()) panel?.gesture(ctx, id)
  })
  wc.on('before-input-event', (_e, input) => {
    if (input.type === 'keyDown' && !input.isAutoRepeat && win.isFocused()) panel?.gesture(ctx, id)
  })
  const pageAtOpen = ctx.state.activePageId
  const own = (value: URL | null) => extensionPage(id, value)
  if (popup) {
    if (process.platform === 'darwin') wc.on('page-title-updated', (e) => e.preventDefault())
    watchPopup(ctx, win, id, profileId)
  }
  const close = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  const unloaded = (ext: Electron.Extension) => {
    if (ext.id === id) close()
  }
  const unsubscribe = whenExtensionUnloads(ses, unloaded)
  win.once('closed', () => {
    unsubscribe()
    if (!popup && options?.get(id) === win) options.delete(id)
  })
  function open(href: string) {
    const url = webURL(href)
    if (url && !parent.isDestroyed()) {
      const space = ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)
      if (space?.profileId === profileId) send(ctx, 'link', { where: 'foreground', url: url.href })
    }
  }
  wc.setWindowOpenHandler(({ url }) => {
    open(url)
    return { action: 'deny' }
  })
  wc.on('will-navigate', (event, href) => {
    if (!own(URL.parse(href))) {
      event.preventDefault()
      open(href)
    }
  })
  wc.on('will-redirect', (event, href, _inPlace, main) => {
    if (main && !own(URL.parse(href))) event.preventDefault()
  })
  wc.on('before-input-event', (e, key) => {
    if (key.type !== 'keyDown') return
    const mac = process.platform === 'darwin'
    // Some key equivalents are delivered to Chromium first. Use the
    // resolved menu binding so a remapped or unbound action stays so.
    if (popup && !key.isComposing && (key.meta || key.control || key.alt)) {
      const shortcut = Menu.getApplicationMenu()?.getMenuItemById('extension:' + id)?.accelerator
      if (shortcut && shortcut === accelerator(keyStroke(key, mac), mac)) {
        e.preventDefault()
        if (!key.isAutoRepeat) win.close()
        return
      }
    }
    if (
      (popup && key.key === 'Escape') ||
      ((mac ? key.meta : key.control) && shortcutCode(key) === 'KeyW')
    ) {
      e.preventDefault()
      win.close()
    }
  })
  let refresh: (() => void) | undefined
  let notifySize!: () => void
  const sized = new Promise<void>((resolve) => {
    notifySize = resolve
  })
  if (popup) {
    let moved: Electron.Point | undefined
    let sizing = false
    let dragging = false
    const layout = (size?: Electron.Size) => {
      if (parent.isDestroyed() || win.isDestroyed()) return
      const bounds = parent.getBounds()
      const work = screen.getDisplayMatching(moved ? { ...moved, width: 1, height: 1 } : bounds).workArea
      const frame = win.getBounds()
      const content = win.getContentBounds()
      const width = size
        ? Math.min(Math.max(25, Math.round(size.width)), 800) + frame.width - content.width
        : frame.width
      const height = size
        ? Math.min(Math.max(25, Math.round(size.height)), 600) + frame.height - content.height
        : frame.height
      const fit = { width: Math.min(work.width, width), height: Math.min(work.height, height) }
      const point = extensionPosition(bounds, work, fit, moved)
      if (
        point.x === frame.x &&
        point.y === frame.y &&
        fit.width === frame.width &&
        fit.height === frame.height
      )
        return
      sizing = true
      try {
        win.setBounds({ ...point, ...fit })
      } finally {
        sizing = false
      }
    }
    layout()
    let observed: Electron.Size | undefined
    // The extension API host may apply a default size once its load promise
    // resolves. Restore the extension's measured size before the first show.
    refresh = () => layout(observed)
    wc.on('dom-ready', () => {
      if (own(URL.parse(wc.getURL()))) wc.send('arc:watch-extension-size')
    })
    wc.ipc.on('arc:extension-size', (e, size) => {
      if (e.senderFrame !== wc.mainFrame || !own(URL.parse(e.senderFrame.url))) return
      if (!Number.isFinite(size?.width) || !Number.isFinite(size?.height)) return
      observed = size
      layout(size)
      notifySize()
    })
    wc.on('preferred-size-changed', (_e, size) => {
      if (size.width > 0 && size.height > 0) layout(observed ?? size)
    })
    win.on('will-move', () => {
      if (!sizing) dragging = true
    })
    win.on('move', () => {
      if (!dragging || sizing || win.isDestroyed()) return
      const { x, y } = win.getBounds()
      moved = { x, y }
    })
    win.on('moved', () => {
      if (!dragging) return
      dragging = false
    })
  }
  try {
    await load()
    if (popup) await Promise.race([sized, new Promise((resolve) => setTimeout(resolve, 120))])
    if (
      win.isDestroyed() ||
      !own(URL.parse(wc.getURL())) ||
      sheetActive(ctx) ||
      (popup &&
        (pageAtOpen !== ctx.state.activePageId ||
          ctx.shieldPages ||
          parent.isDestroyed() ||
          parent.isMinimized() ||
          !(canShow ? canShow() : parent.isFocused() || win.isFocused())))
    ) {
      if (canShow) throw Error('The popup could not open in the active window.')
      return close()
    }
    refresh?.()
    if (!win.isVisible()) win.show()
  } catch (e) {
    if (win.isDestroyed() && !canShow) return
    close()
    throw e
  }
}
