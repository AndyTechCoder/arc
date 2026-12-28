import type { WebContents } from 'electron'
import type { PageLocation } from '../shared/nativePage'
import { appKit } from './appKit'
import { guestPreferences, launches } from './guestInfo'
import { whenMainCommit, type WindowContext } from './windows'

// Each focus rectangle belongs to a visible document. The isolated world
// reports fractions of the viewport, never a screen rectangle or any text.
export function watchFocusHighlight(
  guest: WebContents,
  owner: () => WindowContext,
  bounds: () => PageLocation | undefined,
) {
  const draw = appKit?.pageFocus
  if (!draw) return
  const id = guest.id
  let host: WindowContext['window'] | undefined
  let timer: NodeJS.Timeout | undefined
  const clear = () => {
    clearTimeout(timer)
    if (host && !host.isDestroyed()) draw(host.getNativeWindowHandle(), id)
    host = undefined
  }
  guest.on('blur', clear)
  whenMainCommit(guest, clear)
  guest.once('destroyed', clear)
  guest.ipc.on('arc:page-focus', (event, box?: Electron.Rectangle) => {
    if (event.senderFrame !== guest.mainFrame) return
    if (!box) return clear()
    const ctx = owner()
    const page = bounds()
    const profileId = launches.get(guest)?.profileId
    const info = guestPreferences.get(id)
    if (
      !page?.visible ||
      page.blank ||
      page.chrome ||
      ctx.shieldPages ||
      !info?.active ||
      !info.visible ||
      ctx.window.isDestroyed() ||
      !ctx.window.isFocused() ||
      !guest.isFocused() ||
      !ctx.store.data.profiles.find((p) => p.id === profileId)?.focusHighlight
    )
      return
    if (
      ![box.x, box.y, box.width, box.height].every(Number.isFinite) ||
      box.width <= 0 ||
      box.height <= 0
    )
      return
    const x = Math.round(Math.max(0, box.x) * page.width)
    const y = Math.round(Math.max(0, box.y) * page.height)
    const width = Math.round(Math.min(1, box.x + box.width) * page.width) - x
    const height = Math.round(Math.min(1, box.y + box.height) * page.height) - y
    if (width <= 0 || height <= 0) return
    const shown = draw(
      ctx.window.getNativeWindowHandle(),
      id,
      page.x,
      page.y,
      page.width,
      page.height,
      x,
      y,
      width,
      height,
    )
    if (shown) {
      host = ctx.window
      clearTimeout(timer)
      timer = setTimeout(clear, 1700)
      timer.unref()
    }
  })
  return clear
}
