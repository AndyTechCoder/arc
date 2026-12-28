import type { HandlerDetails, WebContents } from 'electron'
import type { MenuPosition, NativeMenuItem } from '../shared/bridge'
import { webURL } from '../shared/urls'
import { guestPreferences, launches } from './guestInfo'
import { nativeMenu } from './menus'
import { whenMainCommit, hostOfGuest, send, whenMoved, type WindowContext } from './windows'

type Entry = { label: string; url?: string }
type Blocked = { origin: string; entries: Entry[]; overflow: boolean }
const blocked = new WeakMap<WebContents, Blocked>()
type InputKind = 'click' | 'key' | 'notification'
const gestures = new WeakMap<WebContents, { start: number; kind: InputKind }>()

// Electron 45's window-open handler runs synchronously, before creating
// the child. It doesn't expose Chromium's userGesture flag at that point.
// Record actual input from the browser process, never an assertion by the
// site. Spend at most one activation, including when a site opens a blank
// document first and then fills it synchronously.
export function popupGesture(guest: WebContents, kind: InputKind = 'key') {
  gestures.set(guest, { start: performance.now(), kind })
}

export function takePopupGesture(guest: WebContents) {
  const gesture = gestures.get(guest)
  gestures.delete(guest)
  if (!gesture) return
  const age = performance.now() - gesture.start
  // A desktop notification can be clicked before its tab is foregrounded.
  if (gesture.kind === 'notification' && age < 1000) return gesture.kind
  if (age > 5000 || !guestPreferences.get(guest.id)?.visible) return
  // A delayed script open can spend activation, but it does not carry
  // the placement of a link clicked a few seconds earlier.
  return age < 1000 ? gesture.kind : 'deferred'
}

function blockedCount(guest: WebContents) {
  const list = blocked.get(guest)
  return list ? list.entries.length + Number(list.overflow) : 0
}

function announce(ctx: WindowContext, guest: WebContents) {
  const pageId = launches.get(guest)?.pageId
  if (pageId && !guest.isDestroyed())
    send(ctx, 'guestPopups', { id: guest.id, pageId, count: blockedCount(guest) })
}

export function refreshBlockedPopups(ctx: WindowContext, guest: WebContents) {
  if (blocked.has(guest)) announce(ctx, guest)
}

export function watchPopups(ctx: WindowContext, guest: WebContents) {
  function reset() {
    gestures.delete(guest)
    if (blocked.delete(guest)) announce(ctx, guest)
  }
  // Fragment changes and history.pushState leave the same document active.
  whenMainCommit(guest, reset)
  guest.on('render-process-gone', reset)
  whenMoved(guest, (next) => {
    ctx = next
    gestures.delete(guest)
  })
}

export function recordPopup(
  ctx: WindowContext,
  guest: WebContents,
  origin: string,
  details: HandlerDetails,
) {
  let list = blocked.get(guest)
  if (list?.origin !== origin) {
    list = { origin, entries: [], overflow: false }
    blocked.set(guest, list)
  }
  if (list.overflow) return
  // Bound retained URLs and menu updates even on an indefinitely repeating
  // request. Never retain POST data, a referrer, or a reference to a child.
  if (list.entries.length >= 25) list.overflow = true
  else if (details.postBody)
    list.entries.push({ label: 'Form submission · Allow pop-ups and try again' })
  else if (details.url === 'about:blank')
    list.entries.push({ label: 'Blank window · Allow pop-ups and try again' })
  else {
    const url = details.url.length <= 8192 ? webURL(details.url) : null
    if (!url) list.entries.push({ label: 'Pop-up · Allow pop-ups and try again' })
    else {
      const description = url.origin + (url.pathname === '/' ? '' : url.pathname)
      const label = description.length > 78 ? description.slice(0, 77) + '…' : description
      list.entries.push({ label, url: url.href })
    }
  }
  announce(ctx, guest)
}

export async function showBlockedPopups(ctx: WindowContext, guest: WebContents, point?: MenuPosition) {
  const list = blocked.get(guest)
  const source = launches.get(guest)
  if (!list || !source) return null
  const entries = [...list.entries]
  const host = new URL(list.origin).host
  const items: NativeMenuItem[] = [
    { label: entries.length === 1 ? 'Pop-up Blocked' : 'Pop-ups Blocked', disabled: true },
    ...entries.map((item, index) => ({ id: String(index), label: item.label, disabled: !item.url })),
  ]
  if (list.overflow) items.push({ label: 'More pop-ups were blocked', disabled: true })
  items.push(
    {},
    { id: 'allow', label: 'Always Allow Pop-ups from ' + host },
    { id: 'dismiss', label: 'Keep Blocking' },
  )
  const choice = await nativeMenu(ctx, items, point)
  if (
    !choice ||
    guest.isDestroyed() ||
    ctx.window.isDestroyed() ||
    blocked.get(guest) !== list ||
    hostOfGuest(guest) !== ctx.window.webContents ||
    !guestPreferences.get(guest.id)?.visible ||
    webURL(guest.getURL())?.origin !== list.origin ||
    launches.get(guest) !== source
  )
    return null

  if (choice === 'allow' || choice === 'dismiss') {
    blocked.delete(guest)
    announce(ctx, guest)
    return choice === 'allow' ? { profileId: source.profileId, origin: list.origin } : null
  }
  const item = entries[Number(choice)]
  const index = list.entries.indexOf(item)
  if (index >= 0 && item?.url) {
    list.entries.splice(index, 1)
    if (!list.entries.length) blocked.delete(guest)
    announce(ctx, guest)
    // Only the chosen URL, as a new browser navigation without an opener.
    send(ctx, 'link', { id: guest.id, url: item.url, where: 'foreground' })
  }
  return null
}
