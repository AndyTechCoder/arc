import { focusChild } from './desktopFrame'
import { hostOfGuest } from './windows'
import { type WebContents } from 'electron'
import { type Requests, type SheetChoice, type SheetRequest, installDelay } from '../shared/bridge'
import { send, type WindowContext } from './windows'

interface Pending {
  sheet: SheetRequest
  shown?: number
  guest?: WebContents
  finish: (choice: SheetChoice) => void
}
const pending = new WeakMap<WindowContext, Pending>()
const selected = new WeakSet<WebContents>()

export function sheetActive(ctx: WindowContext) {
  return pending.has(ctx)
}
export function cancelSheet(ctx: WindowContext) {
  pending.get(ctx)?.finish('cancel')
}

export function sheetFocus(ctx: WindowContext, guest: WebContents, active: boolean) {
  if (active) selected.add(guest)
  else {
    selected.delete(guest)
    const operation = pending.get(ctx)
    if (operation?.guest === guest) operation.finish('cancel')
  }
}

// Only the window's trusted top-level UI may decide. In particular a page
// cannot supply the callback, accept for a different window or replay a key.
export function answerSheet(ctx: WindowContext, { id, choice }: Requests['sheetAnswer'][0]) {
  const op = pending.get(ctx)
  if (!op || op.sheet.id !== id) return false
  if (choice === 'shown') {
    op.shown ??= performance.now()
    return true
  }
  if (choice !== 'cancel') {
    if (choice !== 'accept' && !(op.sheet.kind === 'quit' && choice === 'suppress')) return false
    if (op.shown === undefined || ctx.window.isDestroyed() || !ctx.window.isFocused()) return false
    if (op.sheet.kind === 'install' && performance.now() - op.shown < installDelay) return false
  }
  op.finish(choice)
  return true
}

export function askSheet(ctx: WindowContext, sheet: SheetRequest, guest?: WebContents) {
  const win = ctx.window
  if (
    !ctx.ready ||
    win.isDestroyed() ||
    !win.isVisible() ||
    win.webContents.isCrashed() ||
    pending.has(ctx)
  )
    return Promise.resolve<SheetChoice>('cancel')
  if (
    sheet.kind === 'install' &&
    (!guest ||
      !selected.has(guest) ||
      guest.isDestroyed() ||
      guest.id !== sheet.guestId ||
      hostOfGuest(guest) !== win.webContents ||
      !win.isFocused() ||
      ctx.shieldPages)
  )
    return Promise.resolve<SheetChoice>('cancel')
  return new Promise<SheetChoice>((resolve) => {
    const chrome = win.webContents
    const cancel = () => finish('cancel')
    const navigate = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
      if (event.isMainFrame) cancel()
    }
    const acknowledged = setTimeout(() => {
      if (pending.get(ctx)?.shown === undefined) cancel()
    }, 4000)
    function finish(choice: SheetChoice) {
      if (pending.get(ctx)?.sheet !== sheet) return
      pending.delete(ctx)
      clearTimeout(acknowledged)
      win.off('closed', cancel)
      win.off('hide', cancel)
      chrome.off('render-process-gone', cancel)
      chrome.off('did-start-navigation', navigate)
      guest?.off('destroyed', cancel)
      guest?.off('render-process-gone', cancel)
      guest?.off('did-start-navigation', navigate)
      if (!win.isDestroyed() && !chrome.isDestroyed() && !chrome.isCrashed())
        send(ctx, 'sheetClosed', sheet.id)
      resolve(choice)
    }
    pending.set(ctx, { sheet, finish, guest })
    win.once('closed', cancel)
    win.once('hide', cancel)
    chrome.once('render-process-gone', cancel)
    chrome.on('did-start-navigation', navigate)
    guest?.once('destroyed', cancel)
    guest?.once('render-process-gone', cancel)
    guest?.on('did-start-navigation', navigate)
    focusChild(win, chrome)
    send(ctx, 'sheet', sheet)
  })
}
