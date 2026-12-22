import type { WebContents } from 'electron'
import { randomUUID } from 'node:crypto'
import { localFile } from '../shared/localFile'
import { webURL } from '../shared/urls'
import { taskDocument } from './guestInfo'
import { askSheet, cancelSheet, sheetActive } from './sheets'
import { activeTaskKey, endTasks } from './tasks'
import { fromGuest, whenDestroyed, whenMainNavigation, whenMoved } from './windows'

// Chromium's hang monitor is authoritative. Avoid polling page scripts,
// which can be suspended, behind a prompt or paused by the developer.
export function watchResponsiveness(guest: WebContents) {
  let timer: NodeJS.Timeout | undefined
  let dismiss: (() => void) | undefined
  let stalled = false
  let revision = 0

  function clear() {
    revision++
    stalled = false
    clearTimeout(timer)
    timer = undefined
    dismiss?.()
    dismiss = undefined
  }

  function schedule(ms: number) {
    if (!stalled || timer || dismiss || guest.isDestroyed()) return
    timer = setTimeout(() => {
      timer = undefined
      const token = revision
      void offer()
        .catch(() => {
          if (token === revision) clear()
        })
        .finally(() => {
          if (token === revision) schedule(15_000)
        })
    }, ms).unref()
  }

  async function offer() {
    if (guest.isDestroyed() || guest.isCrashed()) return
    const ctx = fromGuest(guest)
    const page = taskDocument(guest)
    if (
      !ctx ||
      !page?.active ||
      ctx.state.activePageId !== page.pageId ||
      ctx.window.isDestroyed() ||
      !ctx.window.isFocused() ||
      ctx.shieldPages ||
      sheetActive(ctx) ||
      guest.isDevToolsOpened()
    )
      return
    const key = activeTaskKey(ctx, guest)
    if (!key) return
    const url = guest.getURL()
    const file = localFile(url)
    const origin = file ? 'Local file' : webURL(url)?.origin
    if (!origin) return
    const title = (file?.title || guest.getTitle())
      .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
      .trim()
      .slice(0, 256)
    const id = randomUUID()
    const token = revision
    dismiss = () => cancelSheet(ctx, id)
    const choice = await askSheet(
      ctx,
      {
        kind: 'stalled',
        id,
        guestId: guest.id,
        pageId: page.pageId,
        origin,
        title,
      },
      guest,
    )
    if (revision !== token) return
    dismiss = undefined
    if (choice !== 'accept') return
    // A reply can race a recovered document, the start of navigation,
    // a renderer replacement, a second owner or a window transfer.
    if (
      !stalled ||
      guest.isDestroyed() ||
      guest.isCrashed() ||
      guest.isDevToolsOpened() ||
      guest.getURL() !== url ||
      fromGuest(guest) !== ctx ||
      ctx.window.isDestroyed() ||
      !ctx.window.isFocused() ||
      ctx.state.activePageId !== page.pageId ||
      activeTaskKey(ctx, guest) !== key
    )
      return
    if (endTasks(ctx, [key])) clear()
  }

  guest.on('unresponsive', () => {
    if (stalled || guest.isDestroyed() || guest.isCrashed()) return
    stalled = true
    // Let brief stalls resolve before asking the user to intervene.
    schedule(750)
  })
  guest.on('responsive', clear)
  guest.on('render-process-gone', clear)
  whenMoved(guest, clear)
  whenMainNavigation(guest, clear)
  whenDestroyed(guest, clear)
}
