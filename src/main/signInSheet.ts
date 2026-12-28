import { powerMonitor, type BaseWindow, type Session, type WebContents } from 'electron'
import { claimSignIn } from './sheets'
import {
  whenMainCommit,
  hostOfGuest,
  whenDestroyed,
  whenMainNavigation,
  whenMoved,
  type WindowContext,
} from './windows'

type Request = { session: Session; origin: string; navigation: boolean; cancel: () => void }
const active = new Map<WebContents, Request>()

export function cancelSignIn(session: Session, origin?: string) {
  for (const prompt of active.values())
    if (prompt.session === session && (!origin || prompt.origin === origin)) prompt.cancel()
}

export function cancelChallenge(guest: WebContents) {
  const request = active.get(guest)
  // An HTTP challenge ends with its navigation. A page may start a
  // passkey request while its images or subframes are still loading.
  if (request?.navigation) request.cancel()
}

// All browser sign-in sheets use the same ownership and cancellation
// rules. Only a live, foreground document can start or complete one.
export function signInSheet(guest: WebContents, pageId: string, owner: () => WindowContext | undefined) {
  const stop = () => active.get(guest)?.cancel()
  whenMainNavigation(guest, stop)
  whenMainCommit(guest, stop)
  guest.on('render-process-gone', stop)
  whenDestroyed(guest, stop)
  whenMoved(guest, stop)

  return function present<T>(
    kind: 'http' | 'passkey',
    origin: string,
    show: (
      win: BaseWindow,
      id: string,
      signal: AbortSignal,
    ) => Promise<T | undefined | null> | undefined,
    reply: (answer?: T) => void,
  ) {
    const ctx = owner()
    if (!ctx || active.has(guest)) return false
    const cancel = () => finish()
    const claim = claimSignIn(ctx, guest, pageId, cancel)
    if (!claim) return false
    const { id, release } = claim
    const controller = new AbortController()
    const win = ctx.window
    const chrome = win.webContents
    const moved = (e: Electron.WebContentsDidStartNavigationEventParams) => {
      if (e.isMainFrame) cancel()
    }
    const timer = setTimeout(cancel, 3 * 60_000)
    timer.unref()
    active.set(guest, { session: guest.session, origin, navigation: kind === 'http', cancel })
    win.once('closed', cancel)
    win.once('hide', cancel)
    win.once('minimize', cancel)
    chrome.once('render-process-gone', cancel)
    chrome.on('did-start-navigation', moved)
    powerMonitor.once('lock-screen', cancel)
    powerMonitor.once('suspend', cancel)

    function finish(answer?: T | null) {
      if (active.get(guest)?.cancel !== cancel) return
      active.delete(guest)
      release()
      clearTimeout(timer)
      win.off('closed', cancel)
      win.off('hide', cancel)
      win.off('minimize', cancel)
      chrome.off('render-process-gone', cancel)
      chrome.off('did-start-navigation', moved)
      powerMonitor.off('lock-screen', cancel)
      powerMonitor.off('suspend', cancel)
      controller.abort()
      const valid =
        answer != null &&
        !win.isDestroyed() &&
        !guest.isDestroyed() &&
        !chrome.isDestroyed() &&
        !chrome.isCrashed() &&
        !guest.isCrashed() &&
        win.isVisible() &&
        owner() === ctx &&
        hostOfGuest(guest) === chrome
      reply(valid ? answer : undefined)
    }
    try {
      const result = show(win, id, controller.signal)
      if (result) void result.then(finish, cancel)
      else cancel()
    } catch {
      cancel()
    }
    return true
  }
}

export type SignInSheet = ReturnType<typeof signInSheet>
