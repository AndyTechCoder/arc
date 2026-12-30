import type { Requests } from '../shared/bridge'
import { shortcutCode } from '../shared/shortcutCode'
import { currentExtensionDocument } from './extensionDocuments'
import { askApplicationSync } from './browserQuestions'
import { trackBackgroundPage, resumeBackgroundPage } from './backgroundCPU'
import { deferDuringFocus } from './desktopFrame'
import { downloadCloseCheck } from './downloads'
import { whenMainCommit, whenDestroyed, whenMoved } from './windows'
import { app, type WebContents } from 'electron'
import { cancelSheet, sheetActive } from './sheets'
import { localFile } from '../shared/localFile'
import { documentURL, webURL } from '../shared/urls'
import { send, windows, type WindowContext } from './windows'
import { isSubmittedDocument } from './resubmission'
import { sameOriginDocuments } from '../shared/sameOriginDocuments'
import { tabsForPages } from '../shared/pageRetention'

type Document = {
  guest: WebContents
  context: WindowContext
  pageId: string
  interactive: boolean
  edited: boolean
  generation: number
}
const documents = new Map<WebContents, Document>()
let checking = false
let quitting = false

function decide(entry: Document, timeout = false, context = entry.context) {
  const { guest } = entry
  if (guest.isDestroyed() || context.window.isDestroyed()) return true
  const origin =
    webURL(guest.getURL())?.origin ??
    localFile(guest.getURL())?.title ??
    currentExtensionDocument(guest)?.name
  if (!origin) return true
  if (context.window.isMinimized()) context.window.restore()
  if (!context.window.isVisible()) context.window.show()
  return (
    askApplicationSync(context.window, {
      type: 'warning',
      title: origin,
      message: timeout ? 'Page is not responding. Leave site?' : 'Leave site?',
      detail: 'Changes that you made may not be saved.\n\n' + origin,
      buttons: ['Cancel', 'OK'],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
    }) === 1
  )
}

export function watchDocument(context: WindowContext, guest: WebContents, pageId: string) {
  const entry: Document = { context, guest, pageId, interactive: false, edited: false, generation: 0 }
  whenMoved(guest, (next) => {
    if (context !== next) entry.generation++
    context = next
    entry.context = next
  })
  documents.set(guest, entry)
  trackBackgroundPage(guest, pageId, () => entry.edited)
  whenDestroyed(guest, () => documents.delete(guest))
  whenMainCommit(guest, () => {
    entry.interactive = false
    entry.edited = false
    entry.generation++
  })
  guest.on('before-mouse-event', (_, input) => {
    if (input.type !== 'mouseDown') return
    entry.interactive = true
    if (checking) entry.generation++
  })
  guest.on('before-input-event', (_, input) => {
    if (input.type !== 'keyDown') return
    entry.interactive = true
    if (entry.edited && !checking) return
    // A cross-origin or opaque child has no preload and cannot report a
    // trusted input to the top document. Keep the tab on a possible edit
    // in that frame. Do not retain the keystroke or inspect its contents.
    const possibleEdit =
      input.isComposing ||
      (input.meta || (input.control && !input.alt)
        ? shortcutCode(input) === 'KeyV' || shortcutCode(input) === 'KeyX'
        : input.key?.length === 1 ||
          input.code === 'Backspace' ||
          input.code === 'Delete' ||
          input.code === 'Enter' ||
          input.code === 'NumpadEnter')
    if (!possibleEdit) return
    if (checking) entry.generation++
    const focused = guest.focusedFrame
    if (!focused || focused === guest.mainFrame || focused.detached) return
    const origin = focused.origin
    if (!origin || origin === 'null' || origin !== guest.mainFrame.origin) resumeEdit(guest)
  })
  guest.ipc.on('arc:edited', (event) => {
    if (event.senderFrame === guest.mainFrame) {
      entry.interactive = true
      resumeEdit(guest)
    }
  })
  // For real navigations Chromium runs the site's own handlers. Electron's
  // preventDefault means "override the veto", so only call it after OK.
  guest.on('will-prevent-unload', (event) => {
    if (decide(entry)) event.preventDefault()
    else if (!guest.isDestroyed())
      send(context, 'stayedOnPage', {
        pageId,
        id: guest.id,
        url: currentExtensionDocument(guest)?.address ?? guest.getURL(),
        title: guest.getTitle(),
      })
  })
}

// A same-Profile history transfer may restore edited controls without
// another user input event. Preserve the idle-cleanup protection.
export function resumeEdit(guest: WebContents) {
  const entry = documents.get(guest)
  if (entry) {
    entry.generation++
    entry.edited = true
    void resumeBackgroundPage(guest)
  }
}

export function protectedTabs(context: WindowContext, scope?: 'otherWindows') {
  const ids = new Set<string>()
  for (const entry of documents.values()) {
    if (entry.context.store === context.store && (entry.edited || isSubmittedDocument(entry.guest)))
      ids.add(entry.pageId)
  }
  const tabs = new Set(tabsForPages(context.store.data, ids))
  for (const win of windows.values()) {
    if (win.store !== context.store || (scope === 'otherWindows' && context === win)) continue
    for (const id of win.state.protectedIds) tabs.add(id)
  }
  return tabs
}

// Removing an Electron webview destroys it without consulting the page.
// Ask the activated documents in an isolated world before mutating the
// workspace. No return text, page content or form value crosses this boundary.
function wantsToStay(owners: typeof sameOriginDocuments) {
  if (!navigator.userActivation.hasBeenActive) return false
  for (const owner of owners()) {
    const view = owner.defaultView
    // A previous handler can remove or navigate a frame. Only consult
    // the same document and never dispatch a veto to a new page.
    if (!view || view.document !== owner || !view.navigator.userActivation.hasBeenActive) continue
    const event = owner.createEvent('BeforeUnloadEvent')
    event.initEvent('beforeunload', false, true)
    view.dispatchEvent(event)
    if (event.defaultPrevented || Boolean(event.returnValue)) return true
  }
  return false
}

async function inspect(entry: Document) {
  const { guest } = entry
  if (
    guest.isDestroyed() ||
    guest.isCrashed() ||
    (!documentURL(guest.getURL()) && !currentExtensionDocument(guest))
  )
    return false
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      Promise.resolve(resumeBackgroundPage(guest)).then(() =>
        guest
          .executeJavaScriptInIsolatedWorld(218, [
            { code: '(' + wantsToStay.toString() + ')(' + sameOriginDocuments.toString() + ')' },
          ])
          .then((value) => value === true),
      ),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), 1600)
      }),
    ])
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

type Scope = (entry: Document) => boolean
function candidates(match: Scope) {
  return [...documents.values()].filter(
    (entry) => entry.interactive && match(entry) && !entry.guest.isDestroyed(),
  )
}

async function confirm(scope: Scope, parent?: WindowContext) {
  if (checking) return false
  const entries = candidates(scope)
  if (!entries.length) return true
  checking = true
  try {
    // All pages answer in parallel. A clean answer from one tab must not
    // approve a later edit while another page is still deciding. Also
    // account for new interactive pages and documents that moved windows.
    const versions = new Map(entries.map((entry) => [entry, entry.generation]))
    const unchanged = () =>
      entries.every((entry) => !entry.guest.isDestroyed() && versions.get(entry) === entry.generation) &&
      candidates(scope).every((entry) => versions.has(entry))
    const answers = await Promise.all(entries.map(inspect))
    if (!unchanged()) return false
    for (const [i, entry] of entries.entries()) {
      if (answers[i] === false) continue
      if (!decide(entry, answers[i] === null, parent) || !unchanged()) return false
    }
    return true
  } finally {
    checking = false
  }
}

export async function confirmHandoff(guest: WebContents, target: WindowContext) {
  const entry = documents.get(guest)
  if (!entry?.interactive || !entry.edited) return true
  const allowed = await confirm((candidate) => candidate === entry, target)
  if (
    !allowed &&
    !entry.context.window.isDestroyed() &&
    !target.window.isDestroyed() &&
    target.window.isFocused()
  ) {
    entry.context.window.show()
    entry.context.window.focus()
  }
  return allowed
}

export function confirmSidebarRestore(context: WindowContext) {
  return confirm(
    (entry) => entry.context.store === context.store && entry.context.options.mode === 'browser',
    context,
  )
}

export async function confirmPages(context: WindowContext, target: Requests['confirmPages'][0]) {
  const pages = new Set(Array.isArray(target) ? target : target.pages)
  const tabs = Array.isArray(target) ? undefined : new Set(target.tabs)
  // A different window can have its own Peek on a shared tab, including
  // a parked preview with an edited form. Only include it when the whole
  // tab is leaving. A reload or closing a single pane does not drop it.
  function matches(entry: Document) {
    if (entry.context.store !== context.store) return false
    if (pages.has(entry.pageId)) return true
    const owner = entry.context.state.peekOwners?.[entry.pageId]
    return !!(owner && tabs?.has(owner))
  }
  return confirm(matches)
}

const closingGroup = new WeakSet<WindowContext>()

// A single cancellation must leave every Little Arc window and its draft
// intact. Use normal close events after all pages have agreed, so window
// bounds, Archive entries and media cleanup follow the traffic lights.
export async function closeLittleWindows(batch: WindowContext[]) {
  if (quitting || checking || !batch.length) return
  if (
    deferDuringFocus(() => {
      void closeLittleWindows(batch)
    })
  )
    return
  const targets = new Set(
    batch.filter((ctx) => ctx.options.mode === 'little' && !ctx.promoted && !ctx.window.isDestroyed()),
  )
  const blocked = [...targets].find(sheetActive)
  if (blocked) {
    if (blocked.window.isMinimized()) blocked.window.restore()
    blocked.window.show()
    blocked.window.focus()
    return
  }
  const inGroup = (entry: Document) => targets.has(entry.context)
  if (!(await confirm(inGroup)) || quitting) return
  if ([...targets].some((ctx) => ctx.promoted || sheetActive(ctx))) return
  for (const ctx of targets) {
    if (ctx.window.isDestroyed()) continue
    closingGroup.add(ctx)
    try {
      ctx.window.close()
    } finally {
      closingGroup.delete(ctx)
    }
  }
}

// Quit and window close wait for a single decision across all affected
// documents. A cancellation must not remove one tab, snapshot a shorter
// session, or leave the next attempt armed to bypass the page.
export function guardWindow(context: WindowContext) {
  const win = context.window
  let confirmed = false
  win.on('close', (event) => {
    if (confirmed || quitting || closingGroup.has(context) || context.promoted || event.defaultPrevented)
      return
    if (
      deferDuringFocus(() => {
        if (!win.isDestroyed()) win.close()
      })
    ) {
      event.preventDefault()
      return
    }
    if (sheetActive(context)) {
      event.preventDefault()
      cancelSheet(context)
      return
    }
    // A completed move emptied this temporary window. Its documents
    // already consented, but their webviews may be one frame behind.
    if (context.options.mode === 'blank' && !context.store.data.spaces[0].today.length) return
    const checkDownloads = context.options.mode === 'incognito' ? downloadCloseCheck(context) : undefined
    if (checkDownloads?.() === false) {
      event.preventDefault()
      return
    }
    const targets = (e: Document) => e.context === context
    if (!candidates(targets).length) return
    event.preventDefault()
    void confirm(targets).then((allow) => {
      if (!allow || win.isDestroyed() || checkDownloads?.() === false) return
      confirmed = true
      try {
        win.close()
      } finally {
        confirmed = false
      }
    })
  })
}

// Tag only the before-quit event caused by this click. A cancelled sheet,
// download or dirty document must not turn a later Quit into a relaunch.
let requestingRelaunch = false
export function relaunchBrowser() {
  if (quitting || checking || requestingRelaunch) return
  requestingRelaunch = true
  try {
    app.quit()
  } finally {
    requestingRelaunch = false
  }
}

export function guardQuit(warn: (relaunch: boolean) => boolean | Promise<boolean>, save: () => void) {
  let asking = false
  app.on('before-quit', (event) => {
    if (event.defaultPrevented) return
    if (quitting) {
      save()
      return
    }
    const relaunch = requestingRelaunch
    if (checking || asking || deferDuringFocus(relaunch ? relaunchBrowser : () => app.quit())) {
      event.preventDefault()
      return
    }
    // The transfer alert replaces the optional Quit sheet. Checking again
    // after page vetoes catches a new transfer started in another window.
    const checkDownloads = downloadCloseCheck()
    asking = true
    const accept = () => {
      quitting = true
      // Schedule at the final shutdown event, after normal close checks.
      // Replaying the original arguments could open an old email or file.
      if (relaunch)
        app.once('will-quit', () => {
          app.relaunch({ args: app.isPackaged ? [] : [app.getAppPath()] })
        })
    }
    const response = checkDownloads() ?? warn(relaunch)
    if (response === true && !candidates(() => true).length) {
      accept()
      save()
      return
    }
    event.preventDefault()
    if (response === false) {
      asking = false
      return
    }
    // Re-read the documents after the browser sheet. Other windows can
    // still receive edits while the quit question is being answered.
    void Promise.resolve(response)
      .then((allow) => allow && confirm(() => true))
      .then((allow) => {
        if (!allow || checkDownloads() === false) return
        accept()
        app.quit()
      })
      .catch((error) => console.error('Could not confirm quit', error))
      .finally(() => {
        asking = false
      })
  })
}
