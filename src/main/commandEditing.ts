import type { WebContents } from 'electron'
import type { DocumentEdit } from '../shared/commands'
import { webURL } from '../shared/urls'
import { canFocusChild, focusChild } from './desktopFrame'
import { guestPreferences } from './guestInfo'
import { sheetActive } from './sheets'
import { hostOfGuest, type WindowContext } from './windows'

// Bind the native editing command to the document that opened the bar.
// A frame can survive a reload at the very same URL. Invalidate the
// choice as soon as that frame or the top-level page starts navigating.
const commandEdits = new WeakMap<
  WindowContext,
  {
    guest: WebContents
    frame: Electron.WebFrameMain
    url: string
    unchanged: () => Promise<boolean>
    release(): void
  }
>()

function editableGuest(ctx: WindowContext, guest: WebContents) {
  if (
    guest.isDestroyed() ||
    !canFocusChild(ctx.window) ||
    hostOfGuest(guest) !== ctx.window.webContents ||
    sheetActive(ctx) ||
    ctx.commandBarShield === undefined ||
    ctx.shieldPages
  )
    return false
  const pref = guestPreferences.get(guest.id)
  return (
    pref?.active &&
    pref.visible &&
    !pref.peekPage &&
    !guest.isLoadingMainFrame() &&
    !!webURL(guest.getURL())
  )
}

// A webview can report a focused main frame after Chromium silently
// returned focus to the body. Compare the actual control by identity only.
// No page text, selection or form value crosses the isolated world.
function sameControl(guest: WebContents) {
  const script = (code: string) =>
    guest.executeJavaScriptInIsolatedWorld(218, [{ code }]).catch(() => false)
  const armed = script(
    'globalThis.arcEditControl = document.activeElement ? new WeakRef(document.activeElement) : null; true',
  )
  return async () => {
    let timer: NodeJS.Timeout | undefined
    try {
      return await Promise.race([
        armed.then(
          (ok) =>
            ok &&
            !guest.isDestroyed() &&
            script(
              '!!document.activeElement && globalThis.arcEditControl?.deref() === document.activeElement',
            ),
        ),
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), 750)
        }),
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}

export function armCommandEdit(ctx: WindowContext, guest?: WebContents) {
  commandEdits.get(ctx)?.release()
  if (!guest || !editableGuest(ctx, guest)) return
  const frame = guest.focusedFrame ?? guest.mainFrame
  if (frame.isDestroyed() || frame.detached) return
  const release = () => {
    commandEdits.delete(ctx)
    ctx.window.off('closed', release)
    guest.off('did-start-navigation', navigate)
  }
  const navigate = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (event.isMainFrame || !event.frame || event.frame === frame) release()
  }
  ctx.window.once('closed', release)
  guest.on('did-start-navigation', navigate)
  commandEdits.set(ctx, { guest, frame, url: guest.getURL(), unchanged: sameControl(guest), release })
}

export async function editFromBar(
  ctx: WindowContext,
  guest: WebContents,
  op: DocumentEdit,
  url?: string,
) {
  const source = commandEdits.get(ctx)
  if (!source || source.guest !== guest || source.url !== url) return false
  const sameDocument = () =>
    commandEdits.get(ctx) === source &&
    editableGuest(ctx, guest) &&
    !source.frame.isDestroyed() &&
    !source.frame.detached &&
    guest.getURL() === url &&
    (guest.focusedFrame ?? guest.mainFrame) === source.frame
  if (!sameDocument()) return false
  focusChild(ctx.window, guest)
  if (!sameDocument() || !(await source.unchanged()) || !sameDocument() || !guest.isFocused())
    return false
  source.release()
  // Keep the clipboard in Chromium, including plain-text conversion.
  if (op === 'selectAll') guest.selectAll()
  else if (op === 'copySelection') guest.copy()
  else guest.pasteAndMatchStyle()
  return true
}
