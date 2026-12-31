import { View, WebContentsView, type Extension } from 'electron'
import { keyStroke } from '../shared/commands'
import { extensionPage, panelTop, maxPanelWidth, type PanelHeading } from '../shared/extensionPanel'
import { webURL } from '../shared/urls'
import { uid } from '../shared/workspace'
import { closingControls, deferDuringFocus, focusChild, foreground } from './desktopFrame'
import { send, type WindowContext } from './windows'
import { watchExtensionView } from './extensionViews'
import { handleExtensionKey } from './menus'
import { sheetActive } from './sheets'

type Frame = { width: number; covered: boolean; left?: number }
type Options = {
  ctx: WindowContext
  profileId: string
  session: Electron.Session
  extension: Extension
  path: string
  url: URL
  tabId?: number
  gesture: (ctx: WindowContext) => void
  close: (ctx: WindowContext, view: ExtensionPanelView) => void
}

// A panel belongs to its extension process. It is not a browser tab and
// never gets a guest ID, a content preload or the shell's IPC bridge.
export class ExtensionPanelView {
  private clip = new View()
  private view: WebContentsView
  private visible = false
  private disposed = false
  private ready = false
  private frame?: Frame
  private focusPending = false
  readonly heading: PanelHeading
  readonly event: { windowId: number; path: string; tabId?: number }

  constructor(private options: Options) {
    const { profileId, session, extension, path, tabId, url } = options
    const close = () => options.close(options.ctx, this)
    const gesture = () => options.gesture(options.ctx)
    const id = extension.id
    this.heading = { key: uid(), profileId, id, name: extension.name, title: '', tabId }
    this.event = { windowId: options.ctx.window.id, path, ...(tabId !== undefined && { tabId }) }
    this.view = new WebContentsView({
      webPreferences: {
        session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        safeDialogs: true,
      },
    })
    this.clip.setBorderRadius(6)
    this.clip.setVisible(false)
    this.clip.addChildView(this.view)
    options.ctx.window.contentView.addChildView(this.clip)
    const page = this.view.webContents
    watchExtensionView(options.ctx.shared, profileId, id, page, 'panel', () => options.ctx.window)
    const own = (href: string) => extensionPage(id, URL.parse(href))
    const link = (href: string) => {
      const value = webURL(href)
      if (value && this.visible && !this.disposed && this.frame && !this.frame.covered)
        send(options.ctx, 'link', { where: 'foreground', url: value.href })
    }
    page.setWindowOpenHandler(({ url }) => {
      link(url)
      return { action: 'deny' }
    })
    page.on('will-navigate', (e, href) => {
      if (!own(href)) {
        e.preventDefault()
        link(href)
      }
    })
    page.on('will-redirect', (e, href, _same, main) => {
      if (main && !own(href)) e.preventDefault()
    })
    page.on('did-navigate', (_e, href) => {
      if (!own(href)) close()
    })
    page.on('before-mouse-event', (_e, input) => {
      if (input.type === 'mouseDown' && this.visible && this.frame && !this.frame.covered) gesture()
    })
    page.on('before-input-event', (event, input) => {
      if (
        input.type !== 'keyDown' ||
        !this.visible ||
        !this.frame ||
        this.frame.covered ||
        !page.isFocused()
      )
        return
      const { ctx } = options
      if (ctx.shieldPages || ctx.commandBarShield !== undefined || sheetActive(ctx)) return
      // The panel can be the first responder. Resolve a bound shortcut
      // before its document consumes the key, without granting a second
      // user gesture to the extension hosting the focused editor.
      if (
        (input.meta || input.control || input.alt) &&
        handleExtensionKey(
          ctx,
          event,
          input,
          keyStroke(input, process.platform === 'darwin', ctx.store.data.settings.shortcuts),
        )
      )
        return
      if (!input.isAutoRepeat) gesture()
    })
    page.on('page-title-updated', (_e, title) => {
      if (this.disposed) return
      this.heading.title = title.startsWith('chrome-extension:') ? '' : title.trim().slice(0, 160)
      if (this.visible) send(options.ctx, 'extensionPanel', this.heading)
    })
    page.once('render-process-gone', close)
    page.once('destroyed', close)
    page.once('did-finish-load', () => {
      this.ready = true
      this.apply()
    })
    void page.loadURL(url.href).catch(() => {
      if (this.disposed) return
      if (this.visible) send(options.ctx, 'toast', 'This extension’s side panel could not open.')
      close()
    })
  }
  move(ctx: WindowContext) {
    // Hand the existing view to its new window. Ignore any final resize or
    // close still in flight from an earlier attachment, even on a round trip.
    this.hide()
    this.heading.key = uid()
    this.options.ctx = ctx
    this.event.windowId = ctx.window.id
    this.clip.setVisible(false)
    ctx.window.contentView.addChildView(this.clip)
  }
  show(focus: boolean) {
    if (this.disposed) return
    this.visible = true
    this.focusPending = focus
    this.heading.layered = !!foreground(this.options.ctx.window)
    send(this.options.ctx, 'extensionPanel', this.heading)
    this.apply()
  }
  layout(frame?: Frame) {
    this.frame = frame
    this.apply()
  }
  hide() {
    this.visible = false
    this.focusPending = false
    this.layout(undefined)
  }
  focus() {
    this.focusPending = true
    this.apply()
  }
  private apply() {
    const win = this.options.ctx.window
    const page = this.view.webContents
    if (this.disposed || win.isDestroyed() || page.isDestroyed() || closingControls(win.webContents))
      return
    const controls = foreground(win)
    const frame = this.frame
    if (!this.visible || !frame || !frame.width || (frame.covered && !controls)) {
      if (page.isFocused()) focusChild(win, win.webContents)
      this.clip.setVisible(false)
      return
    }
    const bounds = win.getContentBounds()
    const width = Math.min(Math.round(frame.width), maxPanelWidth, bounds.width - 272)
    const height = Math.max(0, bounds.height - 20)
    if (width < 2 || height <= panelTop) {
      this.clip.setVisible(false)
      return
    }
    const root = win.contentView
    if (controls) {
      const children = root.children
      const behind = children.indexOf(this.clip) < children.indexOf(controls)
      if (frame.covered !== behind) {
        if (frame.covered) root.addChildView(this.clip, 0)
        else root.addChildView(this.clip)
      }
    }
    // A docked sidebar occupies the leading edge. A floating sidebar
    // overlays it. Keep a stale measurement inside the content area
    // until the renderer reports the next window size.
    const right = bounds.width - 10 - width
    const x = frame.left === undefined ? right : Math.min(frame.left, right - 252)
    this.clip.setBounds({ x, y: 10, width, height })
    this.view.setBounds({ x: 0, y: panelTop, width, height: height - panelTop })
    this.clip.setVisible(true)
    if (frame.covered && page.isFocused()) focusChild(win, win.webContents)
    else if (!frame.covered && this.focusPending && this.ready) {
      this.focusPending = false
      focusChild(win, page)
    }
  }
  destroy() {
    if (this.disposed) return
    this.hide()
    this.disposed = true
    const win = this.options.ctx.window
    const remove = () => {
      if (!win.isDestroyed()) win.contentView.removeChildView(this.clip)
      if (!this.view.webContents.isDestroyed()) this.view.webContents.close()
    }
    if (!deferDuringFocus(remove)) remove()
  }
}
