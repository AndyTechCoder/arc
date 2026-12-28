import { app, shell, type WebContents } from 'electron'
import { appGrant, appLink, isAppScheme, typedApplication, type AppScheme } from '../shared/appLinks'
import { secureWebOrigin, webURL } from '../shared/urls'
import { appKit } from './appKit'
import { canFocusChild } from './desktopFrame'
import { requestSitePermission } from './sessions'
import { cancelLinkQuestions } from './permissionPrompts'
import { watchProtocolHandlers } from './protocolHandlers'
import { handlerLink, handleProtocol } from '../shared/protocolHandlers'
import { askApplication } from './browserQuestions'
import type { Requests } from '../shared/bridge'
import { whenMainCommit, fromGuest, send, whenMoved, type WindowContext } from './windows'

const active = new WeakSet<WebContents>()
const clicks = new WeakMap<WebContents, { at: number; origin: string; href?: string }>()

export function appLinkFocus(guest: WebContents, selected: boolean) {
  if (selected) active.add(guest)
  else {
    active.delete(guest)
    clicks.delete(guest)
    cancelLinkQuestions(guest)
  }
}

type Receiver = { name: string; appleMail: boolean }
function handler(scheme: AppScheme | 'todoist:'): Receiver | undefined {
  // Ask Launch Services about the scheme alone. The destination and
  // message are never part of the grant or forwarded to the shell UI.
  try {
    // Opening our own mailto registration through Launch Services would
    // redeliver the draft to whichever regular Profile is active, even
    // when the link started in a Little Arc or Incognito window.
    if (scheme === 'mailto:' && app.isDefaultProtocolClient('mailto')) {
      if (!appKit?.openAppleMail) return
      return { name: 'Mail', appleMail: true }
    }
    const raw = app.getApplicationNameForProtocol(scheme).trim()
    if (raw && raw.length <= 100 && !/[\p{Cc}\p{Cf}]/u.test(raw)) return { name: raw, appleMail: false }
  } catch {
    // The OS may have no registered application for this scheme.
  }
  return undefined
}

function unchanged(scheme: AppScheme | 'todoist:', expected: Receiver) {
  const now = handler(scheme)
  return now?.name === expected.name && now.appleMail === expected.appleMail
}

async function launch(receiver: Receiver, href: string) {
  if (!receiver.appleMail) return shell.openExternal(href)
  if (!(await appKit?.openAppleMail?.(href))) throw Error('Couldn’t open Mail.')
}

const asking = new WeakSet<WindowContext>()

// Never reuse a grant from a web page. Confirm the application each
// time and check again after the native sheet returns.
export async function openTypedLink(
  ctx: WindowContext,
  text: string,
): Promise<Requests['openTypedLink'][1]> {
  const { window: win } = ctx
  if (
    typeof text !== 'string' ||
    win.isDestroyed() ||
    !win.isFocused() ||
    asking.has(ctx) ||
    ctx.options.mode === 'settings'
  )
    return 'cancel'
  const link = typedApplication(text)
  if (!link) return 'failed'
  const receiver = handler(link.scheme)
  if (!receiver) return 'missing'
  const { name } = receiver
  asking.add(ctx)
  try {
    const { response } = await askApplication(win, {
      type: 'question',
      message: 'Open ' + name + '?',
      detail: 'The ' + link.scheme + ' link will open in ' + name + ' outside this browser.',
      buttons: ['Cancel', 'Open'],
      cancelId: 0,
      defaultId: 0,
      noLink: true,
    })
    if (response !== 1 || win.isDestroyed() || !win.isFocused()) return 'cancel'
    if (!unchanged(link.scheme, receiver)) return 'changed'
    await launch(receiver, link.href)
    return 'opened'
  } catch {
    return 'failed'
  } finally {
    asking.delete(ctx)
  }
}

export function watchAppLinks(guest: WebContents, profileId: string) {
  watchProtocolHandlers(guest, profileId, () => active.has(guest))
  // Some music players navigate a temporary frame from a button click.
  // An embedded page cannot start this on the main document's behalf.
  guest.on('will-frame-navigate', (event) => {
    if (event.isMainFrame || !isAppScheme(event.url.slice(0, event.url.indexOf(':') + 1))) return
    event.preventDefault()
    if (event.initiator === guest.mainFrame) openAppLink(guest, profileId, event.url, true)
  })
  guest.ipc.on('arc:app-click', (e, text: string) => {
    if (e.senderFrame !== guest.mainFrame || !active.has(guest)) return
    const origin = webURL(guest.getURL())?.origin
    if (!origin) return
    const click = { at: performance.now(), origin, href: appLink(text)?.href ?? handlerLink(text)?.href }
    clicks.set(guest, click)
    // A page may cancel the click and keep the original document alive.
    if (click.href)
      setTimeout(() => {
        if (clicks.get(guest) === click) clicks.delete(guest)
      }, 1500).unref()
  })
  whenMainCommit(guest, () => clicks.delete(guest))
  whenMoved(guest, () => appLinkFocus(guest, false))
}

export function openAppLink(
  guest: WebContents,
  profileId: string,
  text: string,
  frame = false,
  where: 'current' | 'foreground' | 'background' = 'current',
) {
  const target = appLink(text)
  const web = !frame && handlerLink(text)
  if (!target && !web) return
  const click = clicks.get(guest)
  clicks.delete(guest)
  const owner = fromGuest(guest)
  if (!click || !owner || owner.shieldPages || performance.now() - click.at > 1500) return
  const { origin } = click
  const selected = () =>
    active.has(guest) &&
    canFocusChild(owner.window) &&
    fromGuest(guest) === owner &&
    webURL(guest.getURL())?.origin === origin
  if (!selected()) return
  if (web && click.href === web.href && owner.options.mode === 'browser') {
    const profile = owner.store.data.profiles.find((p) => p.id === profileId)
    const url = profile && handleProtocol(profile, web.href)
    if (url) {
      cancelLinkQuestions(guest)
      send(owner, 'link', { id: guest.id, url, where })
      return
    }
  }
  if (!target) return
  const { scheme, href } = target
  const receiver = handler(scheme)
  if (!receiver) {
    send(owner, 'toast', 'No app is set to open ' + scheme.slice(0, -1) + ' links.')
    return
  }
  const { name } = receiver
  cancelLinkQuestions(guest)
  // Buttons and rewritten URLs must be explicitly approved each time.
  // Only a direct click from a trustworthy site can use Always open.
  const remember = !frame && click.href === href && !!secureWebOrigin(origin)
  requestSitePermission(
    owner,
    profileId,
    guest,
    origin,
    [appGrant(scheme, name)],
    (allow) => {
      if (!allow || !selected() || !unchanged(scheme, receiver)) return
      void launch(receiver, href).catch(() => send(owner, 'toast', 'Couldn’t open ' + name + '.'))
    },
    { name, scheme, remember, valid: () => selected() && unchanged(scheme, receiver) },
  )
}
