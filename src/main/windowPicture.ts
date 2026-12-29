import { powerMonitor, webContents, type WebContents } from 'electron'
import type { Requests } from '../shared/bridge'
import { automaticPicture } from '../shared/picture'
import { webURL } from '../shared/urls'
import { guestPreferences, launches } from './guestInfo'
import { picture } from './pageMedia'
import { callInProgress } from './documentPicture'
import { hasFloatingVideo } from './videoPicture'
import { fromGuest, whenMainNavigation, whenMoved, type WindowContext } from './windows'

type Entry = {
  ctx: WindowContext
  guest: WebContents
  stop: () => void
  opening: Promise<boolean>
  handedOff?: boolean
  incoming?: boolean
}
let current: Entry | undefined

function finish(entry: Entry, inline: boolean) {
  if (entry !== current) return
  current = undefined
  entry.stop()
  if (inline && !entry.guest.isDestroyed()) void picture(entry.guest, 'return')
}

// A foreground link or a moved page can raise the window before the
// renderer has changed tabs. Keep the existing player until configureGuest
// reports that change. A plain Dock click should still return it at once.
export function expectWindowTab(ctx: WindowContext) {
  if (current?.ctx === ctx) current.incoming = true
}

// A tab switch while the whole window is out of sight hands the ongoing
// request to the normal tab switch logic. Don't issue a second leave or
// pull the player back when another tab becomes visible in that window.
export function updateWindowPicture(guest: WebContents, next: Requests['guestInfo'][0]) {
  const entry = current
  if (entry?.guest !== guest) return
  if (!next.visible && next.autoPip && entry.ctx.store.data.settings.pictureInPicture) {
    entry.handedOff = true
    finish(entry, false)
    return entry.opening
  }
  // configureGuest already handles a global or per-site autoPip change.
  if (!next.autoPip) finish(entry, !next.visible)
  else if (!entry.ctx.store.data.settings.pictureOnAppSwitch) finish(entry, true)
  else if (guestPreferences.get(guest.id)?.windowVideo === 'floating' && next.windowVideo !== 'floating')
    finish(entry, false)
  return undefined
}

function candidate(ctx: WindowContext) {
  const { settings } = ctx.store.data
  if (
    !settings.pictureOnAppSwitch ||
    !settings.pictureInPicture ||
    ctx.shieldPages ||
    ctx.window.isDestroyed() ||
    !ctx.ready ||
    hasFloatingVideo()
  )
    return
  let target: WebContents | undefined
  for (const info of guestPreferences.values()) {
    if (info.windowVideo === 'floating') return
    if (
      !info.autoPip ||
      !info.active ||
      !info.visible ||
      info.peekPage ||
      info.windowVideo !== 'playing'
    )
      continue
    const guest = webContents.fromId(info.id)
    if (guest && fromGuest(guest) === ctx) target = guest
  }
  if (!target || callInProgress(target)) return
  const origin = webURL(target.getURL())?.origin
  const id = launches.get(target)?.profileId
  const profile = ctx.store.data.profiles.find((item) => item.id === id)
  if (origin && profile && automaticPicture(profile.sites[origin]) === 'allowed') return target
  return undefined
}

function enter(ctx: WindowContext, guest: WebContents) {
  if (current || candidate(ctx) !== guest || powerMonitor.getSystemIdleState(1) === 'locked') return
  const moved = whenMoved(guest, () => finish(entry, true))
  const navigating = whenMainNavigation(guest, (event) => {
    if (!event.isSameDocument) finish(entry, false)
  })
  const end = () => finish(entry, false)
  const locked = () => finish(entry, true)
  guest.once('destroyed', end)
  powerMonitor.on('lock-screen', locked)
  powerMonitor.on('suspend', locked)
  const entry: Entry = {
    ctx,
    guest,
    stop() {
      moved()
      navigating()
      guest.off('destroyed', end)
      powerMonitor.off('lock-screen', locked)
      powerMonitor.off('suspend', locked)
    },
    opening: picture(guest, 'leave', () => {
      if (!entry.handedOff) return current === entry && candidate(ctx) === guest
      const next = guestPreferences.get(guest.id)
      return !!next?.autoPip && !next.visible && fromGuest(guest) === ctx
    }),
  }
  current = entry
  void entry.opening.then((opened) => {
    if (!opened) finish(entry, false)
  })
}

// Electron 45 forwards real NSWindow occlusion changes as hide/show.
// A blur alone might mean another display or a small window over the page.
// Capture one playing pane at the edge, never poll or start on a later
// background autoplay. Ignore brief transitions and hidden startup windows.
export function observeWindowPicture(ctx: WindowContext) {
  const win = ctx.window
  let shown = false
  let timer: NodeJS.Timeout | undefined
  const hide = () => {
    if (!shown) return
    shown = false
    clearTimeout(timer)
    if (current?.ctx === ctx) {
      // Covered again while a tab was arriving. Drop the pending return.
      current.incoming = false
      return
    }
    const guest = candidate(ctx)
    if (!guest) return
    const url = guest.getURL()
    timer = setTimeout(() => {
      timer = undefined
      if (!guest.isDestroyed() && guest.getURL() === url) enter(ctx, guest)
    }, 220)
  }
  const cancel = () => {
    clearTimeout(timer)
    timer = undefined
    if (current?.ctx === ctx) finish(current, true)
  }
  const show = () => {
    if (win.isDestroyed() || win.isMinimized() || shown) return
    shown = true
    const entry = current
    if (entry?.ctx === ctx && entry.incoming) {
      // If the move was cancelled, the destination reused the active tab,
      // or the renderer is hung, never strand an automatic player.
      entry.incoming = false
      clearTimeout(timer)
      timer = setTimeout(() => finish(entry, true), 1200)
    } else cancel()
  }
  win.on('show', show)
  win.on('restore', show)
  win.on('hide', hide)
  win.on('minimize', hide)
  win.once('closed', cancel)
}
