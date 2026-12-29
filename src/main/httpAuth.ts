import type { WebContents, BaseWindow } from 'electron'
import { appKit } from './appKit'
import { challengeOrigin, signInValues, type SignIn } from './httpChallenge'
import { signInWindow } from './signInWindow'
import { cancelChallenge, type SignInSheet } from './signInSheet'
import { whenMainCommit, whenMainNavigation, whenMoved, type WindowContext } from './windows'
import { canChooseSignIn, chooseSignIn } from './savedDataWindow'
import { loginOrigin } from '../shared/savedData'

// The sheet that just closed can still be the key window for one turn
// of the run loop. Wait for the same parent without activating another
// window or bringing the browser forward after the user switches apps.
function parentReady(win: BaseWindow, signal: AbortSignal) {
  if (signal.aborted || win.isDestroyed()) return false
  if (win.isFocused()) return true
  return new Promise<boolean>((resolve) => {
    function focused() {
      if (win.isDestroyed() || win.isFocused()) finish()
    }
    function finish() {
      clearTimeout(timer)
      win.off('focus', focused)
      signal.removeEventListener('abort', finish)
      resolve(!signal.aborted && !win.isDestroyed() && win.isFocused())
    }
    const timer = setTimeout(finish, 1000)
    win.on('focus', focused)
    signal.addEventListener('abort', finish, { once: true })
  })
}

// Handle only the live WebContents that owns this top-level navigation.
// Chromium verifies the challenge and owns its Profile's HTTP auth cache.
// Nothing is stored in the workspace or forwarded to the sidebar or page.
export function watchHttpAuth(
  guest: WebContents,
  present: SignInSheet,
  profileId: string,
  owner: () => WindowContext | undefined,
) {
  let target: string | undefined
  const stop = () => {
    target = undefined
    cancelChallenge(guest)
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
  whenMainCommit(guest, stop)
  whenMoved(guest, stop)

  guest.on('login', (event, response, authInfo, callback) => {
    const origin = challengeOrigin(target, response, authInfo)
    if (!origin || event.defaultPrevented) return
    present<SignIn>(
      'http',
      origin,
      async (win, id, signal) => {
        event.preventDefault()
        const ctx = owner()
        const live = () =>
          !!ctx &&
          !signal.aborted &&
          !win.isDestroyed() &&
          !guest.isDestroyed() &&
          owner() === ctx &&
          ctx.window === win &&
          ctx.options.mode === 'browser' &&
          ctx.store === ctx.shared &&
          loginOrigin(origin) === origin &&
          challengeOrigin(target, response, authInfo) === origin &&
          ctx.store.data.profiles.some(
            (p) => p.id === profileId && !p.disabledFill?.includes('passwords'),
          )
        const retry = !response.firstAuthAttempt
        const mac = process.platform === 'darwin'
        const dismiss = () => appKit?.dismissSitePrompt(id)
        const scheme = authInfo.scheme.toLowerCase() === 'basic' ? 'Basic' : 'Digest'
        // Returning to manual entry does not retry the network request
        // or reset the lifetime of the browser's original challenge.
        for (;;) {
          const saved = !!ctx && live() && canChooseSignIn(ctx, profileId)
          const result = mac
            ? appKit?.httpAuth(win.getNativeWindowHandle(), id, origin, retry, saved)
            : signInWindow(win, origin, retry, signal, saved)
          if (result && mac) signal.addEventListener('abort', dismiss, { once: true })
          const answer = await result
          signal.removeEventListener('abort', dismiss)
          // A fast server can challenge the very same navigation again
          // before the sheet has handed back focus. Wait before replying
          // to Chromium so the retry can claim its original parent safely.
          if (!answer || !(await parentReady(win, signal))) return
          if (answer !== 'saved') return answer
          if (!ctx || !saved || !live()) return
          if (!canChooseSignIn(ctx, profileId)) continue
          const choice = await chooseSignIn(
            ctx,
            profileId,
            { field: 'http', origin, scheme },
            signal,
            live,
          )
          if (!choice || !(await parentReady(win, signal)) || !live()) return
          if (choice !== 'manual') return choice
        }
      },
      (answer) => {
        const values =
          answer &&
          challengeOrigin(target, response, authInfo) === origin &&
          signInValues(answer.username, answer.password)
        if (values) callback(values.username, values.password)
        else callback()
      },
    )
  })
}
