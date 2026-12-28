import type { WebContents } from 'electron'
import { appKit } from './appKit'
import { challengeOrigin, signInValues, type SignIn } from './httpChallenge'
import { signInWindow } from './signInWindow'
import { cancelChallenge, type SignInSheet } from './signInSheet'
import { whenMainCommit, whenMainNavigation, whenMoved } from './windows'

// Handle only the live WebContents that owns this top-level navigation.
// Chromium verifies the challenge and owns its Profile's HTTP auth cache.
// Nothing is stored in the workspace or forwarded to the sidebar or page.
export function watchHttpAuth(guest: WebContents, present: SignInSheet) {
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
      (win, id, signal) => {
        event.preventDefault()
        const retry = !response.firstAuthAttempt
        if (process.platform !== 'darwin') return signInWindow(win, origin, retry, signal)
        const result = appKit?.httpAuth(win.getNativeWindowHandle(), id, origin, retry)
        if (result) signal.addEventListener('abort', () => appKit?.dismissSitePrompt(id), { once: true })
        return result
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
