import { uid } from '../shared/workspace'
import { appKit } from './appKit'
import { iconServiceUnavailable } from './fileIcons'
import { focusChild } from './desktopFrame'
import { hostOfGuest } from './windows'
import { type WebContents } from 'electron'
import {
  type Requests,
  type SheetChoice,
  type SheetRequest,
  type SitePrompt,
  delayedSheet,
  sheetActionDelay,
  promptLimit,
} from '../shared/bridge'
import { send, type WindowContext } from './windows'

type Decision = { choice: SheetChoice; value?: string; silence?: boolean }
interface Pending {
  sheet: SheetRequest | { kind: 'signIn'; id: string; pageId: string }
  shown?: number
  guest?: WebContents
  native?: boolean
  finish: (choice: SheetChoice, value?: string, silence?: boolean) => void
}
const pending = new WeakMap<WindowContext, Pending>()
const selected = new WeakMap<WebContents, boolean>()
const extensionSettings = new WeakSet<Electron.BaseWindow>()

export function markExtensionSettings(win: Electron.BaseWindow) {
  extensionSettings.add(win)
}

// A child remains above its parent even when the browser takes focus.
// Keep the original editor alive and never raise an already hidden or
// minimized window, or a child belonging to another browser.
function hideExtensionSettings(parent: Electron.BaseWindow) {
  const editors = parent
    .getChildWindows()
    .filter(
      (win) => extensionSettings.has(win) && !win.isDestroyed() && win.isVisible() && !win.isMinimized(),
    )
  for (const win of editors) win.hide()
  return () => {
    if (parent.isDestroyed() || !parent.isVisible() || parent.isMinimized()) return
    for (const win of editors) {
      if (!win.isDestroyed() && !win.isMinimized() && win.getParentWindow() === parent)
        win.showInactive()
    }
  }
}

// A browser-owned sign-in sheet participates in the same focus and Escape
// rules, but never accepts a renderer's sheetAnswer or sends it field data.
export function claimSignIn(ctx: WindowContext, guest: WebContents, pageId: string, cancel: () => void) {
  if (
    !ctx.ready ||
    ctx.shieldPages ||
    pending.has(ctx) ||
    // A fast local server may answer before the first layout IPC.
    // The active page ID is already known when its guest is reserved.
    selected.get(guest) === false ||
    ctx.state.activePageId !== pageId ||
    ctx.window.isDestroyed() ||
    !ctx.window.isFocused() ||
    !ctx.window.isVisible() ||
    ctx.window.webContents.isCrashed() ||
    guest.isDestroyed() ||
    hostOfGuest(guest) !== ctx.window.webContents
  )
    return
  const sheet = { kind: 'signIn' as const, id: uid(), pageId }
  pending.set(ctx, { sheet, guest, native: true, finish: cancel })
  return {
    id: sheet.id,
    release() {
      if (pending.get(ctx)?.sheet === sheet) pending.delete(ctx)
    },
  }
}

export function checkSheetOwner(ctx: WindowContext) {
  const operation = pending.get(ctx)
  if (operation && 'pageId' in operation.sheet && ctx.state.activePageId !== operation.sheet.pageId)
    operation.finish('cancel')
}

export function sheetActive(ctx: WindowContext) {
  return pending.has(ctx)
}
export function cancelSheet(ctx: WindowContext, id?: string) {
  const op = pending.get(ctx)
  if (op && (id === undefined || op.sheet.id === id)) op.finish('cancel')
}

export function sheetFocus(ctx: WindowContext, guest: WebContents, active: boolean) {
  selected.set(guest, active)
  if (!active) {
    const operation = pending.get(ctx)
    if (operation?.guest === guest) operation.finish('cancel')
  }
}

// Only the window's trusted top-level UI may decide. In particular a page
// cannot supply the callback, accept for a different window or replay a key.
export function answerSheet(
  ctx: WindowContext,
  { id, choice, value, silence }: Requests['sheetAnswer'][0],
) {
  const op = pending.get(ctx)
  if (!op || op.native || op.sheet.kind === 'signIn' || op.sheet.id !== id) return false
  if (choice === 'shown') {
    op.shown ??= performance.now()
    return true
  }
  if (choice !== 'cancel') {
    if (
      choice !== 'accept' &&
      !(
        ((op.sheet.kind === 'quit' && !op.sheet.relaunch) || op.sheet.kind === 'profileMove') &&
        choice === 'suppress'
      )
    )
      return false
    if (op.shown === undefined || ctx.window.isDestroyed() || !ctx.window.isFocused()) return false
    if (delayedSheet(op.sheet) && performance.now() - op.shown < sheetActionDelay) return false
  }
  if (op.sheet.kind === 'prompt') {
    const text = op.sheet.mode === 'prompt' ? value : ''
    if (choice === 'accept' && (typeof text !== 'string' || text.length > promptLimit)) return false
    op.finish(choice, choice === 'accept' ? text : undefined, op.sheet.repeat && silence === true)
  } else op.finish(choice)
  return true
}

// A Profile switch recreates the document, even on pages that don't
// install a beforeunload handler. Only a completed move may remember the
// user's choice. The caller still has to recheck the original documents.
export function confirmProfileMove(
  ctx: WindowContext,
  { name, count, destination }: Requests['confirmProfileMove'][0],
): Promise<SheetChoice> {
  if (
    !['browser', 'blank', 'little'].includes(ctx.options.mode) ||
    typeof name !== 'string' ||
    !Number.isSafeInteger(count) ||
    count < 1
  )
    return Promise.resolve('cancel')
  if (ctx.shared.data.settings.warnBeforeProfileMove === false) return Promise.resolve('accept')
  return askSheet(ctx, { id: uid(), kind: 'profileMove', name: name.slice(0, 256), count, destination })
}

export function askSheet(
  ctx: WindowContext,
  sheet: Exclude<SheetRequest, SitePrompt>,
  guest?: WebContents,
) {
  return present(ctx, sheet, guest).then((reply) => reply.choice)
}

const dismissing = new WeakMap<WindowContext, () => void>()
export function shieldPages(ctx: WindowContext, active: Requests['shieldPages'][0]) {
  // A Command Bar intercepts a page press without blocking prompts,
  // navigation or focus while a command is being carried out.
  ctx.commandBarShield =
    active && typeof active === 'object' && Number.isSafeInteger(active.commandBar)
      ? active.commandBar
      : undefined
  ctx.shieldPages = active === 'zap' ? active : active === true
  if (!ctx.shieldPages) dismissing.get(ctx)?.()
}

export async function askPrompt(
  ctx: WindowContext,
  sheet: SitePrompt,
  guest: WebContents,
): Promise<Decision> {
  if (ctx.shieldPages || dismissing.has(ctx)) return { choice: 'cancel' }
  const answer = await present(ctx, sheet, guest)
  // JavaScript can immediately ask a second question in the same task.
  // Resume only after the browser has removed this modal from the page.
  if (ctx.shieldPages && !ctx.window.isDestroyed()) {
    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(until)
        dismissing.delete(ctx)
        resolve()
      }
      const until = setTimeout(finish, 1000)
      dismissing.set(ctx, finish)
    })
  }
  return answer
}

function present(ctx: WindowContext, sheet: SheetRequest, guest?: WebContents) {
  const win = ctx.window
  if (
    !ctx.ready ||
    win.isDestroyed() ||
    !win.isVisible() ||
    win.webContents.isCrashed() ||
    pending.has(ctx)
  )
    return Promise.resolve<Decision>({ choice: 'cancel' })
  // Switch can own a review while the underlying page is shielded. Only
  // a local browser operation may present it, never a request from a site.
  if (sheet.kind === 'extensionReview' && (guest || !win.isFocused()))
    return Promise.resolve<Decision>({ choice: 'cancel' })
  if (
    sheet.kind !== 'quit' &&
    sheet.kind !== 'profileMove' &&
    sheet.kind !== 'extensionReview' &&
    (!guest ||
      (sheet.kind === 'prompt'
        ? sheet.pageId !== ctx.state.activePageId || selected.get(guest) === false
        : !selected.get(guest)) ||
      guest.isDestroyed() ||
      guest.id !== sheet.guestId ||
      hostOfGuest(guest) !== win.webContents ||
      !win.isFocused() ||
      ctx.shieldPages)
  )
    return Promise.resolve<Decision>({ choice: 'cancel' })
  return new Promise<Decision>((resolve) => {
    const chrome = win.webContents
    const native = sheet.kind === 'prompt' && !!appKit?.sitePrompt
    const cancel = () => finish('cancel')
    const navigate = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
      if (event.isMainFrame) cancel()
    }
    const acknowledged = setTimeout(() => {
      if (pending.get(ctx)?.shown === undefined) cancel()
    }, 4000)
    let restoreSettings: (() => void) | undefined
    function finish(choice: SheetChoice, value?: string, silence?: boolean) {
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
      if (native) appKit?.dismissSitePrompt(sheet.id)
      else if (!win.isDestroyed() && !chrome.isDestroyed() && !chrome.isCrashed())
        send(ctx, 'sheetClosed', sheet.id)
      restoreSettings?.()
      resolve({ choice, value, silence })
    }
    pending.set(ctx, { sheet, finish, guest, native })
    win.once('closed', cancel)
    win.once('hide', cancel)
    chrome.once('render-process-gone', cancel)
    chrome.on('did-start-navigation', navigate)
    guest?.once('destroyed', cancel)
    guest?.once('render-process-gone', cancel)
    guest?.on('did-start-navigation', navigate)
    if (native && sheet.kind === 'prompt') {
      // The OS sheet owns keyboard focus. A page, extension or renderer
      // reply must never accept it. Keep the same document lifetime and
      // cancellation hooks as the cross-platform prompt.
      clearTimeout(acknowledged)
      try {
        const response = appKit!.sitePrompt(
          win.getNativeWindowHandle(),
          sheet.id,
          sheet.origin,
          sheet.message,
          sheet.initial.replace(/[\r\n]/g, ''),
          sheet.repeat,
          sheet.mode,
          iconServiceUnavailable(),
        )
        if (!response) return cancel()
        void response.then((answer) => {
          const silence = sheet.repeat && answer?.silence === true
          const text = answer?.value
          if (typeof text !== 'string' || text.length > promptLimit)
            return finish('cancel', undefined, silence)
          finish('accept', text.replace(/[\r\n]/g, ''), silence)
        }, cancel)
      } catch {
        cancel()
      }
      return
    }
    if (sheet.kind === 'extensionReview') restoreSettings = hideExtensionSettings(win)
    focusChild(win, chrome)
    send(ctx, 'sheet', sheet)
  })
}
