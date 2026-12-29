import type { Session, WebContents } from 'electron'
import { createdPull, pullRoot } from '../shared/pulls'
import { fromGuest, send } from './windows'

const pending = new WeakMap<WebContents, () => void>()

// Only observe the create form's redirect in regular Profiles. Don't read
// cookies, form contents or page scripts. Require the destination to commit
// successfully in the same foreground tab before offering a Live Folder.
export function watchPullCreation(ses: Session, profileId: string) {
  ses.webRequest.onBeforeRedirect({ urls: ['https://github.com/*/pull/create*'] }, (redirect) => {
    const guest = redirect.webContents
    if (!guest || guest.isDestroyed() || guest.mainFrame !== redirect.frame) return
    const owner = fromGuest(guest)
    if (owner?.options.mode !== 'browser') return
    const link = createdPull(guest.getURL(), redirect)
    if (!link) return

    const { statusCode, resourceType } = redirect
    pending.get(guest)?.()
    const finish = (url: string, success: boolean) => {
      clear()
      if (success && fromGuest(guest) === owner && pullRoot(url)?.url === link)
        send(owner, 'pullCreated', { guestId: guest.id, profileId, url: link })
    }
    // For a followed redirect Chromium can report the create response's
    // 302/303 here even though it has committed the destination document.
    const committed = (_: Electron.Event, url: string, status: number) =>
      finish(url, (status >= 200 && status < 300) || status === statusCode)
    const inPage = (_: Electron.Event, url: string, main: boolean) => {
      if (main) finish(url, resourceType === 'xhr')
    }
    const clear = () => {
      clearTimeout(timer)
      pending.delete(guest)
      guest.off('did-navigate', committed)
      guest.off('did-navigate-in-page', inPage)
      guest.off('destroyed', clear)
    }
    const timer = setTimeout(clear, 30_000)
    timer.unref()
    pending.set(guest, clear)
    guest.on('did-navigate', committed)
    guest.on('did-navigate-in-page', inPage)
    guest.once('destroyed', clear)
  })
}
