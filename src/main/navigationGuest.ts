import { whenMoved } from './windows'
import { webContents, type WebContents } from 'electron'
import type { Requests } from '../shared/bridge'
import { webURL } from '../shared/urls'
import { forgetTransfers, ownsPage, type Handoff } from './ownership'
import { fromGuest, type WindowContext } from './windows'
import type { SavedNavigation } from './navigation'

type Launch = Requests['prepareGuest'][0]
const live = new WeakMap<WebContents, Launch>()

export function clearNavigation(ctx: WindowContext, profileId: string, urls?: Set<string>) {
  forgetTransfers(ctx, profileId)
  for (const guest of webContents.getAllWebContents()) {
    if (live.get(guest)?.profileId !== profileId || fromGuest(guest)?.library !== ctx.library) continue
    const history = guest.navigationHistory
    if (!urls) history.clear()
    else
      for (let i = history.length() - 1; i >= 0; i--) {
        if (i !== history.getActiveIndex() && urls.has(history.getEntryAtIndex(i)?.url ?? ''))
          history.removeEntryAtIndex(i)
      }
  }
}

export function startNavigation(
  ctx: WindowContext,
  guest: WebContents,
  launch: Launch,
  handoff?: Handoff,
  adopted = false,
) {
  whenMoved(guest, (next) => {
    ctx = next
  })
  live.set(guest, launch)
  const { library } = ctx
  const { pageId, profileId, url } = launch
  const saved = !adopted && webURL(url) ? library.navigation(profileId, pageId, url) : undefined
  const history = guest.navigationHistory
  let scroll = saved?.scroll
  let restoring = !adopted
  // Only a settled, top-level web document can update its own record.
  function record() {
    if (guest.isDestroyed() || ctx.window.isDestroyed() || !ownsPage(ctx, launch)) return
    const current = guest.getURL()
    if (!webURL(current)) return
    const index = history.getActiveIndex()
    const entries = history.getAllEntries()
    if (entries[index]?.url !== current) return
    try {
      library.saveNavigation(profileId, pageId, current, { index, entries, scroll })
    } catch {
      // Running out of disk space must not interrupt navigation.
      console.warn('Could not save tab history')
    }
  }
  guest.on('did-navigate', (_, current) => {
    if (current !== url || !restoring) scroll = undefined
    record()
  })
  guest.on('did-navigate-in-page', (_, current, main) => {
    if (!main) return
    if (current !== url || !restoring) scroll = undefined
    record()
  })
  guest.on('did-finish-load', () => {
    if (restoring && scroll && guest.getURL() === url) guest.send('resume-scroll', scroll)
    restoring = false
    record()
  })
  guest.ipc.on('arc:position', (event, position: SavedNavigation['scroll']) => {
    if (guest.isDestroyed() || event.senderFrame !== guest.mainFrame || restoring || !position) return
    if (!Number.isFinite(position.left) || !Number.isFinite(position.top)) return
    scroll = position
    record()
  })
  // Loading a child's request again would lose the original opener,
  // resubmit a form or replace a document written by its parent.
  if (adopted) return
  // Chromium handles history entries and navigation itself, including
  // repeated visits to one URL. Only the selected entry issues a request.
  const source = handoff ?? saved
  if (source && (handoff || source.entries.length > 1)) {
    void history.restore({ entries: source.entries, index: source.index }).catch(() => {
      if (!guest.isDestroyed() && !guest.getURL() && !guest.isLoading())
        void guest.loadURL(url).catch(() => {})
    })
  } else void guest.loadURL(url).catch(() => {})
}
