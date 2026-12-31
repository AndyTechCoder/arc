import type { WebContents } from 'electron'
import type { CommandEditScope, DocumentEdit } from '../shared/commands'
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
    armed: Promise<CommandEditScope | boolean>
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

// Runs in the guest's isolated world. Only a capability or a boolean
// crosses back. Keep control identity and selection endpoints here, never
// the field value, selected text or contents of the pasteboard.
function checkControl(operation?: DocumentEdit) {
  interface Endpoints {
    startNode: WeakRef<Node>
    endNode: WeakRef<Node>
    start: number
    end: number
  }
  const isolated = globalThis as typeof globalThis & {
    arcEditControl?: { element: WeakRef<Element>; writable: boolean; range?: Endpoints }
  }
  let element = document.activeElement
  const shadowRoots: ShadowRoot[] = []
  while (element?.shadowRoot?.activeElement) {
    shadowRoots.push(element.shadowRoot)
    element = element.shadowRoot.activeElement
  }
  const was = isolated.arcEditControl
  if (!element || (operation && was?.element.deref() !== element)) return false
  if (operation && operation !== 'cutSelection' && operation !== 'pasteSelection') return true

  let range: Endpoints | undefined
  let writable = false
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    writable =
      !element.matches(':disabled') &&
      !element.readOnly &&
      (element instanceof HTMLTextAreaElement ||
        ['text', 'search', 'url', 'email', 'tel'].includes(element.type)) &&
      !/\b(?:current-password|new-password|one-time-code)\b/i.test(element.autocomplete)
    if (writable && element.selectionStart != null && element.selectionEnd != null)
      range = {
        startNode: new WeakRef(element),
        endNode: new WeakRef(element),
        start: element.selectionStart,
        end: element.selectionEnd,
      }
  } else if (element instanceof HTMLElement && element.isContentEditable) {
    const [current] = document.getSelection()?.getComposedRanges({ shadowRoots }) ?? []
    if (current && element.contains(current.startContainer) && element.contains(current.endContainer)) {
      writable = true
      range = {
        startNode: new WeakRef(current.startContainer),
        endNode: new WeakRef(current.endContainer),
        start: current.startOffset,
        end: current.endOffset,
      }
    }
  }
  const selection =
    range && (range.start !== range.end || range.startNode.deref() !== range.endNode.deref())
  if (!operation) {
    isolated.arcEditControl = { element: new WeakRef(element), writable, range }
    if (!writable) return true
    return selection ? 'selection' : 'writable'
  }

  if (!writable || !was?.writable || (operation === 'cutSelection' && !selection)) return false
  const before = was.range
  if (!range || !before) return operation === 'pasteSelection' && !range && !before
  return (
    before.start === range.start &&
    before.end === range.end &&
    before.startNode.deref() === range.startNode.deref() &&
    before.endNode.deref() === range.endNode.deref()
  )
}

async function editor(guest: WebContents, op?: DocumentEdit): Promise<CommandEditScope | boolean> {
  if (guest.isDestroyed()) return false
  const code = '(' + checkControl.toString() + ')(' + (op ? JSON.stringify(op) : '') + ')'
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      guest.executeJavaScriptInIsolatedWorld(218, [{ code }]),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), 750)
      }),
    ])
  } catch {
    return false
  } finally {
    clearTimeout(timer)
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
  const source = { guest, frame, url: guest.getURL(), armed: editor(guest), release }
  commandEdits.set(ctx, source)
  return source.armed.then((scope) => {
    if (commandEdits.get(ctx) !== source || guest.isDestroyed() || frame !== guest.mainFrame) return
    return scope === 'selection' || scope === 'writable' ? scope : undefined
  })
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
  const armed = await source.armed
  if (!armed || !sameDocument()) return false
  if (op === 'cutSelection' || op === 'pasteSelection') {
    if (source.frame !== guest.mainFrame || armed === true) return false
    if (op === 'cutSelection' && armed !== 'selection') return false
  }
  focusChild(ctx.window, guest)
  if (!sameDocument() || (await editor(guest, op)) !== true || !sameDocument() || !guest.isFocused())
    return false
  source.release()
  // Keep the clipboard in Chromium, including plain-text conversion.
  if (op === 'selectAll') guest.selectAll()
  else if (op === 'copySelection') guest.copy()
  else if (op === 'cutSelection') guest.cut()
  else if (op === 'pasteSelection') guest.paste()
  else guest.pasteAndMatchStyle()
  return true
}
