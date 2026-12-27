import { powerMonitor, type Session, type WebContents } from 'electron'
import { appKit } from './appKit'
import { challengeOrigin, signInValues, type SignIn } from './httpChallenge'
import { signInWindow } from './signInWindow'
import { claimSignIn } from './sheets'
import { hostOfGuest, whenMainNavigation, whenMoved, type WindowContext } from './windows'

const active = new Map<WebContents, { session: Session; origin: string; cancel: () => void }>()

export function cancelHttpAuth(session: Session, origin?: string) {
  for (const prompt of active.values())
    if (prompt.session === session && (!origin || prompt.origin === origin)) prompt.cancel()
}

// Handle only the live WebContents that owns this top-level navigation.
// Chromium verifies the challenge and owns its Profile's HTTP auth cache.
// Nothing is stored in the workspace or forwarded to the sidebar or page.
export function watchHttpAuth(
  guest: WebContents,
  pageId: string,
  owner: () => WindowContext | undefined,
) {
  let target: string | undefined
  const stop = () => {
    target = undefined
    active.get(guest)?.cancel()
  }
  whenMainNavigation(guest, (event) => {
    stop()
    if (!event.isSameDocument) target = event.url
  })
  guest.on('did-redirect-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) {
      stop()
      target = event.url
    }
  })
  guest.on('did-stop-loading', stop)
  guest.on('did-navigate', stop)
  guest.on('render-process-gone', stop)
  guest.once('destroyed', stop)
  whenMoved(guest, stop)

  guest.on('login', (event, response, authInfo, callback) => {
    const origin = challengeOrigin(target, response, authInfo)
    const ctx = owner()
    if (!ctx || !origin || event.defaultPrevented || active.has(guest)) return
    const cancel = () => finish()
    const claim = claimSignIn(ctx, guest, pageId, cancel)
    if (!claim) return

    event.preventDefault()
    const { id, release } = claim
    const controller = new AbortController()
    const win = ctx.window
    const chrome = win.webContents
    const moved = (e: Electron.WebContentsDidStartNavigationEventParams) => {
      if (e.isMainFrame) cancel()
    }
    const timer = setTimeout(cancel, 3 * 60_000)
    timer.unref()
    active.set(guest, { session: guest.session, origin, cancel })
    win.once('closed', cancel)
    win.once('hide', cancel)
    win.once('minimize', cancel)
    chrome.once('render-process-gone', cancel)
    chrome.on('did-start-navigation', moved)
    powerMonitor.once('lock-screen', cancel)
    powerMonitor.once('suspend', cancel)

    function finish(answer?: SignIn | null) {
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
        answer &&
        !win.isDestroyed() &&
        !guest.isDestroyed() &&
        !chrome.isDestroyed() &&
        !chrome.isCrashed() &&
        !guest.isCrashed() &&
        win.isVisible() &&
        owner() === ctx &&
        hostOfGuest(guest) === chrome &&
        challengeOrigin(target, response, authInfo) === origin
      const values = valid && signInValues(answer.username, answer.password)
      if (values) callback(values.username, values.password)
      else callback()
    }
    try {
      const retry = !response.firstAuthAttempt
      if (process.platform === 'darwin') {
        const result = appKit?.httpAuth(win.getNativeWindowHandle(), id, origin, retry)
        if (!result) return cancel()
        controller.signal.addEventListener('abort', () => appKit?.dismissSitePrompt(id), { once: true })
        void result.then(finish, cancel)
      } else {
        void signInWindow(win, origin, retry, controller.signal).then(finish, cancel)
      }
    } catch {
      cancel()
    }
  })
}
