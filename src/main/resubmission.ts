import type { WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { webURL } from '../shared/urls'
import { askSheet } from './sheets'
import { taskDocument } from './guestInfo'
import { fromGuest, send, whenMainNavigation, type WindowContext } from './windows'

// Only remember the method of the main request. Chromium owns the
// navigation entry and all form contents. Never copy or serialize them.
const submitting = new WeakSet<WebContents>()
const submittedDocuments = new WeakSet<WebContents>()
const offered = new WeakSet<WebContents>()

export function mainRequest(guest: WebContents, method: string) {
  // A 303 after a submission changes the last request to a normal GET.
  if (method === 'POST') submitting.add(guest)
  else submitting.delete(guest)
}

export function watchSubmissions(guest: WebContents) {
  whenMainNavigation(guest, (event) => {
    if (!event.isSameDocument) submitting.delete(guest)
  })
  function commit(cacheMiss: boolean) {
    if (cacheMiss || submitting.has(guest)) submittedDocuments.add(guest)
    else submittedDocuments.delete(guest)
    submitting.delete(guest)
  }
  guest.on('did-navigate', () => commit(false))
  guest.on('did-fail-load', (_, code, _description, _url, main) => {
    // An evicted history entry may have no network request until
    // Chromium receives a decision to submit the form again.
    if (main && code !== -3) commit(code === -400)
  })
}

export async function reloadPage(ctx: WindowContext, guest: WebContents, ignoreCache: boolean) {
  if (!submittedDocuments.has(guest)) {
    if (ignoreCache) guest.reloadIgnoringCache()
    else guest.reload()
    return
  }
  if (offered.has(guest) || guest.isCrashed()) return
  const doc = taskDocument(guest)
  const url = guest.getURL()
  const origin = webURL(url)?.origin
  const index = guest.navigationHistory.getActiveIndex()
  if (!doc?.active || !origin || index < 0 || guest.isLoadingMainFrame()) return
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
    submittedDocuments.has(guest)

  const id = randomUUID()
  const marker = JSON.stringify(id)
  offered.add(guest)
  try {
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
