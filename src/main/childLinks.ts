import type { ContextMenuParams, WebContents } from 'electron'
import type { LinkMessage } from '../shared/bridge'
import { webURL } from '../shared/urls'
import { littleSpace } from '../shared/workspace'
import { guestPreferences } from './guestInfo'
import { nativeEnabled } from './nativePage'
import { expectWindowTab } from './windowPicture'
import { fromGuest, send, whenMainNavigation, whenMoved, type WindowContext } from './windows'

type Placement = 'peek' | 'foreground' | 'background' | 'split' | 'window' | 'little'
interface Intent {
  url: string
  rect?: LinkMessage['rect']
  where?: Placement
  expires: number
  menu: boolean
}
interface Selection {
  key: string
  where: Placement
  url: string
  expires: number
}
const selections = new WeakMap<WebContents, Selection>()

// Little Arc has no sidebar. A menu command for a new tab belongs to
// its regular destination Space, while the independent window stays put.
export function littleTabTarget(ctx: WindowContext) {
  if (ctx.options.mode !== 'little') return
  const space = littleSpace(
    ctx.shared.data,
    ctx.littleTarget ?? ctx.state.spaceId,
    ctx.options.profileId,
  )
  if (space.profileId !== ctx.options.profileId) return
  return { space, target: ctx.recentTabWindow?.(space.id) }
}

export function openLittleTab(ctx: WindowContext, url: string) {
  const destination = littleTabTarget(ctx)
  if (!destination || !webURL(url)) return false
  const { space, target } = destination
  if (target) send(target, 'link', { where: 'background', spaceId: space.id, url })
  else if (ctx.openPageWindow)
    ctx.openPageWindow({ mode: 'browser', profileId: space.profileId, spaceId: space.id, url })
  else return false
  return true
}

// Use Chromium's own source document. Keep it in the requesting
// Profile and the regular tab strip, including from Little Arc.
export function openSourceTab(ctx: WindowContext, guest: WebContents, expected?: string) {
  if (guest.isDestroyed()) return
  const address = guest.getURL()
  if (expected !== undefined && expected !== address) return
  const page = webURL(address)
  if (!page) return
  showSource(ctx, guest, page)
}

// Use the frame Chromium actually hit, including an out-of-process
// child. Never let a delayed menu command fall through to the parent
// or a replacement document after navigation.
export function frameMenuActions(ctx: WindowContext, guest: WebContents, params: ContextMenuParams) {
  const frame = params.frame
  if (!frame) return
  const main = guest.mainFrame
  const address = guest.getURL()
  if (!webURL(address) || frame === main || frame.isDestroyed() || frame.detached || frame.top !== main)
    return
  const target = frame.url
  const page = webURL(target)
  if (!page || page.origin !== frame.origin || params.pageURL !== address || params.frameURL !== target)
    return
  const current = () =>
    !guest.isDestroyed() &&
    fromGuest(guest) === ctx &&
    guestPreferences.get(guest.id)?.visible &&
    guest.getURL() === address &&
    !main.isDestroyed() &&
    !main.detached &&
    guest.mainFrame === main &&
    !frame.isDestroyed() &&
    !frame.detached &&
    frame.top === main &&
    params.frame === frame &&
    frame.url === target &&
    frame.origin === page.origin
  return {
    source: () => {
      if (current()) showSource(ctx, guest, page)
    },
    reload: () => {
      if (current()) frame.reload()
    },
  }
}

function showSource(ctx: WindowContext, guest: WebContents, page: URL) {
  const url = 'view-source:' + page.href
  if (ctx.options.mode !== 'little') {
    send(ctx, 'link', { where: 'foreground', id: guest.id, url })
    return
  }
  const destination = littleTabTarget(ctx)
  if (!destination) return
  const { space, target } = destination
  if (!target) {
    ctx.openPageWindow?.({ mode: 'browser', profileId: space.profileId, spaceId: space.id, url })
    return
  }
  send(target, 'link', { where: 'foreground', spaceId: space.id, url })
  expectWindowTab(target)
  target.window.show()
  target.window.focus()
}

// Only a real native menu action can authorize this exact request without
// a left-button gesture. Do not grant the page a general popup allowance.
export function openMenuLink(
  ctx: WindowContext,
  guest: WebContents,
  p: ContextMenuParams,
  where: LinkMessage['where'],
) {
  if (
    !nativeEnabled(ctx) ||
    guest.isDestroyed() ||
    (where !== 'background' && where !== 'split' && where !== 'little' && where !== 'window') ||
    (ctx.options.mode === 'little' && where === 'split') ||
    !guestPreferences.get(guest.id)?.visible ||
    p.frame !== guest.mainFrame ||
    p.frame.detached ||
    !webURL(p.pageURL) ||
    guest.getURL() !== p.pageURL ||
    !webURL(p.linkURL) ||
    p.linkURL.length > 65536
  )
    return false
  const key = crypto.randomUUID()
  selections.set(guest, { key, where, url: p.linkURL, expires: performance.now() + 1500 })
  try {
    p.frame.send('arc:menu-link', p.linkURL, where, key)
    return true
  } catch {
    selections.delete(guest)
    return false
  }
}

// Placement and an optional animation origin for the very next matching
// child only. Chromium supplies the request, URL, opener and referrer.
export function watchChildLinks(guest: WebContents) {
  let intent: Intent | undefined
  function forget() {
    intent = undefined
    selections.delete(guest)
  }
  whenMainNavigation(guest, forget)
  whenMoved(guest, forget)
  guest.ipc.on('arc:child-link', (event, url, rect, where, key) => {
    if (
      event.senderFrame !== guest.mainFrame ||
      typeof url !== 'string' ||
      url.length > 65536 ||
      (where !== undefined &&
        !['peek', 'foreground', 'background', 'split', 'little', 'window'].includes(where))
    )
      return
    const box =
      rect &&
      [rect.x, rect.y, rect.width, rect.height].every((n) => Number.isFinite(n) && n >= 0 && n <= 100000)
        ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        : undefined
    const selection = selections.get(guest)
    selections.delete(guest)
    const menu =
      !!selection &&
      key === selection.key &&
      where === selection.where &&
      selection.url === url &&
      selection.expires >= performance.now()
    intent = { url, rect: box, where, menu, expires: performance.now() + 800 }
  })
  return (url: string) => {
    const hint = intent
    forget()
    return hint && hint.url === url && hint.expires >= performance.now() ? hint : undefined
  }
}
