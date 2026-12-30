import type { Extension, Session, WebContents } from 'electron'
import { extensionAccess } from '../shared/extensionActions'
import { webURL } from '../shared/webURL'
import { askApplication } from './browserQuestions'
import { activeExtensionTab } from './extensionButtons'
import { whenExtensionUnloads } from './extensionEvents'
import { archivePage, checkArchiveFrames, requestedTab } from './extensionPageCapture'
import { trackExtensionPermission } from './extensionPermissions'
import type { WindowMethod } from './extensionTabMethods'
import { extensionQuestionOwner, withExtensionQuestion } from './extensionWindow'
import { taskDocument } from './guestInfo'
import { sheetActive } from './sheets'
import { fromGuest, whenMainNavigation, whenMoved, type WindowContext } from './windows'

interface Choice {
  id: string
  windowId: number
  time: number
  used: boolean
  image: boolean
  archive?: () => boolean
}

const archives = new WeakMap<Session, ReturnType<typeof trackExtensionPermission>>()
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
    site.hostname.replace(/\.$/, '') === 'chromewebstore.google.com' ||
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
  const image = access === 'click' || access === 'all'
  const rights = archives.get(guest.session)
  const archive = rights?.permitted(ext) ? rights.access(ext).current : undefined
  if (!image && !archive) return
  if (!observed.has(guest)) {
    whenMainNavigation(guest, () => revokeCapture(guest))
    whenMoved(guest, () => revokeCapture(guest))
    observed.add(guest)
  }
  choices.set(guest, {
    id: ext.id,
    windowId: ctx.window.id,
    time: performance.now(),
    used: false,
    image,
    archive,
  })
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

export function bindCapture(ses: Session, candidates: () => WindowContext[], inWindow: WindowMethod) {
  const recent = new Map<string, number[]>()
  whenExtensionUnloads(ses, (ext) => recent.delete(ext.id))
  const permission = trackExtensionPermission(ses, 'pageCapture')
  archives.set(ses, permission)
  async function capture(
    extension: Extension,
    ctx: WindowContext | undefined,
    request: ({ kind: 'image' } & ReturnType<typeof imageOptions>) | { kind: 'archive'; tabId: number },
  ) {
    const guest = ctx && activeExtensionTab(ses, ctx)
    const choice = guest && choices.get(guest)
    if (
      !ctx ||
      !guest ||
      guest.isDestroyed() ||
      !choice ||
      choice.id !== extension.id ||
      choice.used ||
      (request.kind === 'archive' ? request.tabId !== guest.id || !choice.archive?.() : !choice.image) ||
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
      (request.kind !== 'archive' || choice.archive?.()) &&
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
    if (request.kind === 'archive') checkArchiveFrames(guest, site.origin)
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
          message:
            request.kind === 'archive'
              ? 'Allow “' + name + '” to save this page?'
              : 'Allow “' + name + '” to capture this tab?',
          detail:
            request.kind === 'archive'
              ? 'This extension will receive a copy of the page at ' +
                site.origin +
                ', including content outside the visible area, images and embedded addresses. It may contain private information. Only allow extensions you trust.'
              : 'This extension will receive one image of the visible page at ' +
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
      if (request.kind === 'archive')
        return await archivePage(
          guest,
          site.origin,
          () => !!current() && extensionQuestionOwner(ctx, extension.id) === dialog,
        )
      const { format, quality } = request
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
  }
  inWindow('tabs.captureVisibleTab', (extension, currentWindow, windowId, options) => {
    const ctx =
      windowId === undefined || windowId === -2
        ? currentWindow
        : candidates().find((win) => win.window.id === windowId)
    return capture(extension, ctx, { kind: 'image', ...imageOptions(options) })
  })
  inWindow('pageCapture.saveAsMHTML', (extension, current, details) => {
    permission.access(extension).check()
    return capture(extension, current, { kind: 'archive', tabId: requestedTab(details) })
  })
}
