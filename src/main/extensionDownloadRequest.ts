import { WebContentsView, type DownloadItem, type Session, type WebContents } from 'electron'
import { webURL } from '../shared/webURL'
import type { DownloadTarget } from './downloadHolding'
import type { WindowContext } from './windows'

interface Grant {
  ctx: WindowContext
  profileId: string
  address: URL
  target: DownloadTarget
  requestedBy: { id: string; name: string }
  current: () => boolean
}
interface Pending extends Grant {
  fail: () => void
  started: (id: number) => void
  claimed: boolean
}

// The Save sheet authorized exactly one transfer. Never match a grant by
// URL or the active tab: an unrelated page can download the same URL.
const pending = new Map<WebContents, Pending>()

export function blocksDownloadRedirect(page: WebContents | undefined, url: string) {
  const grant = page && pending.get(page)
  return !!grant && webURL(url)?.origin !== grant.address.origin
}

export function claimExtensionDownload(page: WebContents, item: DownloadItem, profileId: string) {
  const grant = pending.get(page)
  if (!grant || grant.claimed) return
  const chain = item.getURLChain()
  if (
    grant.profileId !== profileId ||
    chain[0]?.split('#')[0] !== grant.address.href ||
    [...chain, item.getURL()].some((url) => blocksDownloadRedirect(page, url)) ||
    !grant.current()
  ) {
    grant.fail()
    return
  }
  grant.claimed = true
  return grant
}

// Chromium owns the transfer and its normal progress, cancellation and
// file quarantine handling. This empty initiator never renders a page,
// navigates a tab or receives an Arc preload.
export function beginExtensionDownload(session: Session, grant: Grant) {
  return new Promise<number>((resolve, reject) => {
    const view = new WebContentsView({
      webPreferences: {
        session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        disableDialogs: true,
      },
    })
    const page = view.webContents
    const release = () => {
      clearTimeout(timer)
      pending.delete(page)
      setImmediate(() => {
        if (!view.webContents.isDestroyed()) view.webContents.close()
      })
    }
    const fail = () => {
      release()
      reject(Error('The download could not be started.'))
    }
    const timer = setTimeout(fail, 30_000)
    pending.set(page, {
      ...grant,
      claimed: false,
      fail,
      started(id) {
        release()
        resolve(id)
      },
    })
    try {
      page.downloadURL(grant.address.href)
    } catch {
      fail()
    }
  })
}
