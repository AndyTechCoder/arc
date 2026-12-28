import type { Extension, Session, WebContents } from 'electron'
import { extensionAccess } from '../shared/extensionActions'
import { webURL } from '../shared/webURL'
import { askApplication } from './browserQuestions'
import { activeExtensionTab } from './extensionButtons'
import { whenExtensionUnloads } from './extensionEvents'
import { addExtensionMethod } from './extensionHost'
import { extensionQuestionOwner, withExtensionQuestion } from './extensionWindow'
import { taskDocument } from './guestInfo'
import { sheetActive } from './sheets'
import { fromGuest, whenMainNavigation, whenMoved, type WindowContext } from './windows'

interface Choice {
  id: string
  windowId: number
  time: number
  used: boolean
}

const choices = new WeakMap<WebContents, Choice>()
const observed = new WeakSet<WebContents>()
const pending = new WeakSet<WindowContext>()
const choose = 'Choose the extension on the active tab to request a capture.'
const changed = 'The visible tab changed. Choose the extension again.'

export function revokeCapture(guest: WebContents, id?: string) {
  if (!id || choices.get(guest)?.id === id) choices.delete(guest)
}

// The user must have invoked this extension on this document. The
// activeTab metadata grant can survive same-origin navigations, but
// an opportunity to ask for pixels cannot.
export function offerCapture(ext: Extension, guest: WebContents) {
  const ctx = fromGuest(guest)
  const { permissions, host_permissions: hosts } = ext.manifest
  const site = webURL(guest.getURL())
  if (
    !ctx ||
    !site ||
    guest.isLoadingMainFrame() ||
    !taskDocument(guest)?.active ||
    activeExtensionTab(guest.session, ctx) !== guest
  )
    return
  // A specific host match or the tabs metadata permission alone is
  // insufficient for Chrome's visible-tab API.
  const access = extensionAccess(
    {
      permissions: Array.isArray(permissions) ? permissions : [],
      hosts: Array.isArray(hosts) ? hosts.filter((host: unknown) => host === '<all_urls>') : [],
    },
    site.href,
  )
  if (access !== 'click' && access !== 'all') return
  if (!observed.has(guest)) {
    whenMainNavigation(guest, () => revokeCapture(guest))
    whenMoved(guest, () => revokeCapture(guest))
    observed.add(guest)
  }
  choices.set(guest, { id: ext.id, windowId: ctx.window.id, time: performance.now(), used: false })
}

function imageOptions(raw: unknown = {}) {
  if (
    !raw ||
    typeof raw !== 'object' ||
    Array.isArray(raw) ||
    Object.keys(raw).some((k) => k !== 'format' && k !== 'quality')
  )
    throw Error('Invalid capture options.')
  const { format = 'jpeg', quality = 90 } = raw as chrome.tabs.CaptureVisibleTabOptions
  if (
    (format !== 'jpeg' && format !== 'png') ||
    !Number.isInteger(quality) ||
    quality < 0 ||
    quality > 100
  )
    throw Error('Expected PNG or JPEG with a quality from 0 to 100.')
  return { format, quality }
}

export function bindCapture(
  ses: Session,
  candidates: () => WindowContext[],
  owner: () => WindowContext | undefined,
) {
  const recent = new Map<string, number[]>()
  whenExtensionUnloads(ses, (ext) => recent.delete(ext.id))
  addExtensionMethod(ses, 'tabs.captureVisibleTab', async (extension, windowId, options) => {
    const { format, quality } = imageOptions(options)
    const ctx =
      windowId === undefined || windowId === -2
        ? owner()
        : candidates().find((win) => win.window.id === windowId)
    const guest = ctx && activeExtensionTab(ses, ctx)
    const choice = guest && choices.get(guest)
    if (
      !ctx ||
      !guest ||
      guest.isDestroyed() ||
      !choice ||
      choice.id !== extension.id ||
      choice.used ||
      choice.windowId !== ctx.window.id ||
      performance.now() - choice.time > 15000 ||
      pending.has(ctx)
    )
      throw Error(choose)
    choice.used = true
    const site = webURL(guest.getURL())
    const dialog = extensionQuestionOwner(ctx, extension.id)
    if (!site || !dialog) throw Error(choose)
    const main = guest.mainFrame
    const current = () =>
      choices.get(guest) === choice &&
      !ctx.window.isDestroyed() &&
      ctx.window.isVisible() &&
      !ctx.window.isMinimized() &&
      !ctx.shieldPages &&
      !sheetActive(ctx) &&
      !guest.isDestroyed() &&
      fromGuest(guest) === ctx &&
      activeExtensionTab(ses, ctx) === guest &&
      taskDocument(guest)?.active &&
      !main.isDestroyed() &&
      !main.detached &&
      guest.mainFrame === main &&
      !guest.isLoadingMainFrame() &&
      guest.getURL() === site.href &&
      main.origin === site.origin &&
      ses.extensions.getExtension(extension.id)?.path === extension.path
    if (!current()) throw Error(changed)
    const now = performance.now()
    const samples = (recent.get(extension.id) ?? []).filter((t) => t > now - 1000)
    if (samples.length >= 2) throw Error('At most two visible tab captures are allowed per second.')
    recent.set(extension.id, [...samples, now])
    pending.add(ctx)
    try {
      const name =
        extension.name
          .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
          .trim()
          .slice(0, 100) || extension.id
      const { response } = await withExtensionQuestion(dialog, () =>
        askApplication(dialog, {
          type: 'question',
          message: 'Allow “' + name + '” to capture this tab?',
          detail:
            'This extension will receive one image of the visible page at ' +
            site.origin +
            '. It may include private information. Only allow extensions you trust.',
          buttons: ['Cancel', 'Allow Once'],
          cancelId: 0,
          defaultId: 0,
          noLink: true,
        }),
      )
      if (response !== 1) throw Error('Capture cancelled.')
      if (!current() || extensionQuestionOwner(ctx, extension.id) !== dialog) throw Error(changed)
      // Capture the active WebContents only. A window image could
      // expose browser controls, a popup, or another pane in a split.
      const image = await guest.capturePage(undefined, { stayHidden: true })
      if (!current() || extensionQuestionOwner(ctx, extension.id) !== dialog) throw Error(changed)
      if (image.isEmpty()) throw Error('No image is available for this tab.')
      const bytes = format === 'png' ? image.toPNG() : image.toJPEG(quality)
      if (!bytes.length || bytes.length > 32 * 1024 * 1024) throw Error('This capture is too large.')
      return 'data:image/' + format + ';base64,' + bytes.toString('base64')
    } finally {
      pending.delete(ctx)
      if (choices.get(guest) === choice) revokeCapture(guest)
    }
  })
}
