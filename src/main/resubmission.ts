import type { WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { webURL } from '../shared/urls'
import { askSheet } from './sheets'
import { taskDocument } from './guestInfo'
import { whenMainCommit, fromGuest, send, whenMainNavigation, type WindowContext } from './windows'

// Remember main-frame methods only until commit. Chromium owns the form
// data. A POST followed by a GET can be reloaded by hand, but is never
// eligible for automatic recovery after a network change.
const pending = new WeakMap<WebContents, { last: string; onlyGets: boolean }>()
const offlineEntries = new WeakMap<WebContents, { url: string; index: number }>()
const submittedDocuments = new WeakMap<WebContents, { failed: boolean }>()
const offered = new WeakSet<WebContents>()

// Closing a response to POST loses the result. A normal wake would
// request the same address with GET and could not recreate the document.
export function isSubmittedDocument(guest: WebContents) {
  return submittedDocuments.has(guest) || offered.has(guest)
}

export function mainRequest(guest: WebContents, method: string) {
  pending.set(guest, {
    last: method,
    onlyGets: method === 'GET' && pending.get(guest)?.onlyGets !== false,
  })
}

export function watchSubmissions(guest: WebContents) {
  whenMainNavigation(guest, (event) => {
    if (!event.isSameDocument) pending.delete(guest)
    offlineEntries.delete(guest)
  })
  function commit(failure?: number) {
    if (failure === -400 || pending.get(guest)?.last === 'POST')
      submittedDocuments.set(guest, { failed: failure !== undefined })
    else submittedDocuments.delete(guest)
    pending.delete(guest)
  }
  whenMainCommit(guest, () => commit())
  guest.on('did-fail-load', (_, code, _description, url, main) => {
    if (!main || code === -3) return
    if (code === -106 && pending.get(guest)?.onlyGets && webURL(url)) {
      offlineEntries.set(guest, { url, index: guest.navigationHistory.getActiveIndex() })
    } else offlineEntries.delete(guest)
    // An evicted history entry may have no network request until
    // Chromium receives a decision to submit the form again.
    commit(code)
  })
}

// Called only after the trusted browser window comes online. Losing the
// active tab or replacing a document invalidates a delayed recovery.
export function recoverConnection(ctx: WindowContext, guest: WebContents, expectedURL?: string) {
  const entry = offlineEntries.get(guest)
  const doc = taskDocument(guest)
  if (
    !entry ||
    entry.index < 0 ||
    !doc?.active ||
    ctx.state.activePageId !== doc.pageId ||
    submittedDocuments.has(guest) ||
    offered.has(guest) ||
    pending.has(guest) ||
    ctx.window.isDestroyed() ||
    !ctx.window.isFocused() ||
    guest.isCrashed() ||
    guest.isLoadingMainFrame() ||
    entry.index !== guest.navigationHistory.getActiveIndex() ||
    entry.url !== expectedURL ||
    guest.getURL() !== entry.url
  )
    return
  offlineEntries.delete(guest)
  guest.reload()
}

// A failed navigation can already have painted its Reload button before
// Chromium finishes committing the error document. Wait for this load only.
function errorPageReady(guest: WebContents) {
  return new Promise<boolean>((resolve) => {
    const off = whenMainNavigation(guest, cancel)
    const timeout = setTimeout(cancel, 4000)
    guest.once('did-stop-loading', ready)
    guest.once('destroyed', cancel)
    function ready() {
      finish(true)
    }
    function cancel() {
      finish(false)
    }
    function finish(loaded: boolean) {
      off()
      clearTimeout(timeout)
      guest.off('did-stop-loading', ready)
      guest.off('destroyed', cancel)
      resolve(loaded)
    }
  })
}

export async function reloadPage(ctx: WindowContext, guest: WebContents, ignoreCache: boolean) {
  const submission = submittedDocuments.get(guest)
  if (!submission) {
    if (ignoreCache) guest.reloadIgnoringCache()
    else guest.reload()
    return
  }
  if (offered.has(guest) || guest.isCrashed()) return
  const doc = taskDocument(guest)
  const url = guest.getURL()
  const origin = webURL(url)?.origin
  const index = guest.navigationHistory.getActiveIndex()
  if (!doc?.active || !origin || index < 0) return
  const sameEntry = () =>
    !guest.isDestroyed() &&
    !guest.isCrashed() &&
    !ctx.window.isDestroyed() &&
    ctx.window.isFocused() &&
    fromGuest(guest) === ctx &&
    ctx.state.activePageId === doc.pageId &&
    taskDocument(guest)?.active &&
    guest.getURL() === url &&
    guest.navigationHistory.getActiveIndex() === index &&
    !guest.isLoadingMainFrame() &&
    submittedDocuments.get(guest) === submission

  const id = randomUUID()
  const marker = JSON.stringify(id)
  offered.add(guest)
  try {
    if (guest.isLoadingMainFrame() && (!submission.failed || !(await errorPageReady(guest)))) return
    if (!sameEntry()) return
    // Bind Continue to this specific document, even across a replacement
    // at the same address. This isolated world is separate from site code.
    await guest.executeJavaScriptInIsolatedWorld(403, [{ code: 'globalThis.pendingReload = ' + marker }])
    if (!sameEntry()) return
    const choice = await askSheet(
      ctx,
      {
        id,
        kind: 'resubmit',
        guestId: guest.id,
        pageId: doc.pageId,
        origin,
      },
      guest,
    )
    if (choice !== 'accept' || !sameEntry()) return

    // Electron's ordinary reload stops at Chromium's unimplemented repost
    // dialog. Reload the current document only after explicit consent.
    // Chromium retains the navigation method, body and Back/Forward entries.
    await guest.executeJavaScriptInIsolatedWorld(403, [
      {
        code:
          'if (globalThis.pendingReload === ' +
          marker +
          ') { delete globalThis.pendingReload; location.reload() }',
      },
    ])
  } catch {
    if (sameEntry()) send(ctx, 'toast', 'Couldn’t resubmit the form. Return to the form to try again.')
  } finally {
    offered.delete(guest)
  }
}
