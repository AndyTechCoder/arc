import { committedSource, loadDocument, replayableEntries } from './sourceDocument'
import { whenMainCommit, whenMoved, windows } from './windows'
import { webContents, type WebContents } from 'electron'
import type { Requests } from '../shared/bridge'
import { webURL } from '../shared/urls'
import { findPage } from '../shared/workspace'
import { liveKinds } from './navigationKinds'
import { forgetTransfers, ownsPage, type Handoff } from './ownership'
import { fromGuest, type WindowContext } from './windows'
import { returningFromWarning } from './secureConnection'
import { navigationSnapshot, ReadingPositions, type ScrollOffset } from './navigation'

type Launch = Requests['prepareGuest'][0]
type Tracked = {
  profileId: string
  positions: ReadingPositions
  last?: { index: number; count: number; url: string; title: string }
}
const live = new WeakMap<WebContents, Tracked>()

// Mouse buttons only move inside this document's Back/Forward list.
// A caller that also supports returning to an opener handles false itself.
export function stepPageHistory(guest: WebContents, direction: 'back' | 'forward') {
  const history = guest.navigationHistory
  if (direction === 'back' && history.canGoBack()) {
    returningFromWarning(guest, history.getActiveIndex() - 1)
    history.goBack()
    return true
  }
  if (direction === 'forward' && history.canGoForward()) {
    history.goForward()
    return true
  }
  return false
}

export function forgetNavigationEntry(guest: WebContents, index: number) {
  const tracked = live.get(guest)
  if (tracked) {
    tracked.last = undefined
    tracked.positions.forget(index)
  }
  liveKinds.get(guest)?.forget(index)
}

export function clearNavigation(ctx: WindowContext, profileId: string, urls?: Set<string>) {
  forgetTransfers(ctx, profileId)
  for (const win of windows.values()) {
    if (win.library !== ctx.library || !win.pendingNavigation) continue
    for (const [page, row] of win.pendingNavigation) {
      if (row.profile === profileId && (!urls || row.stack.entries.some((e) => urls.has(e.url))))
        win.pendingNavigation.delete(page)
    }
  }
  for (const guest of webContents.getAllWebContents()) {
    const tracked = live.get(guest)
    if (tracked?.profileId !== profileId || fromGuest(guest)?.library !== ctx.library) continue
    tracked.last = undefined
    const history = guest.navigationHistory
    if (!urls) {
      tracked.positions.forget()
      liveKinds.get(guest)?.forget()
      history.clear()
    } else
      for (let i = history.length() - 1; i >= 0; i--) {
        if (!urls.has(history.getEntryAtIndex(i)?.url ?? '')) continue
        if (i === history.getActiveIndex()) {
          tracked.positions.clearCurrent()
          liveKinds.get(guest)?.forget(i)
        } else if (history.removeEntryAtIndex(i)) forgetNavigationEntry(guest, i)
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
  const { library } = ctx
  const { pageId, profileId, url } = launch
  const reopening = ctx.restoredPages?.delete(pageId)
  const cold = library.takeStartupPage(pageId)
  const pending = ctx.pendingNavigation?.get(pageId)
  if (pending) ctx.pendingNavigation?.delete(pageId)
  const saved =
    !adopted && webURL(url)
      ? pending?.profile === profileId && pending.url === url
        ? navigationSnapshot(pending.stack, url)
        : library.navigation(profileId, pageId, url)
      : undefined
  const history = guest.navigationHistory
  const positions = new ReadingPositions(saved)
  const tracked: Tracked = { profileId, positions }
  live.set(guest, tracked)
  let restoring = !adopted
  // Only a settled, top-level web document can update its own record.
  function record(position?: ScrollOffset, inPage = false) {
    if (guest.isDestroyed() || ctx.window.isDestroyed() || !ownsPage(ctx, launch)) return
    const current = guest.getURL()
    if (!webURL(current)) return
    // Chromium selects the destination of Back/Forward before pagehide
    // reports the old document's final offset. Two different documents
    // can share an address, so match that report to the committed slot.
    const index =
      position && guest.isLoadingMainFrame() ? positions.committedIndex : history.getActiveIndex()
    if (index < 0) return
    const evicted = liveKinds.get(guest)?.takeEviction()
    const previous = tracked.last
    // A site may replace its own history.state on every scroll tick.
    // The state is private to Chromium. Only compare the public fields
    // that can enter our snapshot. At the history limit a push can leave
    // the index, count and every URL unchanged but shift the offsets.
    if (
      inPage &&
      evicted === false &&
      previous?.index === index &&
      previous.url === current &&
      history.length() === previous.count
    ) {
      const active = history.getEntryAtIndex(index)
      if (active?.url === current && active.title.slice(0, 512) === previous.title) return current
    }
    tracked.last = undefined
    const entries = replayableEntries(guest, index, history.getAllEntries())
    if (entries[index]?.url !== current) return
    const offsets = positions.update(entries, index, position, evicted)
    try {
      library.saveNavigation(profileId, pageId, current, { index, entries, ...offsets })
      if (current.length <= 8192)
        tracked.last = {
          index,
          count: entries.length,
          url: current,
          title: entries[index].title.slice(0, 512),
        }
    } catch {
      // Running out of disk space must not interrupt navigation.
      console.warn('Could not save tab history')
    }
    return current
  }
  whenMainCommit(guest, () => {
    committedSource(guest)
    record()
  })
  // Embedded navigations can update the joint session history even when
  // the top-level address stays put.
  guest.on('did-frame-navigate', (_, _url, _code, _status, main) => {
    if (!main) tracked.last = undefined
  })
  guest.on('did-navigate-in-page', (_, _url, main) => {
    if (main) record(undefined, true)
    else tracked.last = undefined
  })
  guest.on('did-finish-load', () => {
    const current = record()
    const point = current && positions.resume()
    if (point && (!restoring || current === url))
      guest.send('resume-scroll', { url: current, point, traversal: !restoring })
    restoring = false
  })
  guest.ipc.on('arc:position', (event, position: ScrollOffset, address: string) => {
    if (guest.isDestroyed() || event.senderFrame !== guest.mainFrame || restoring || !position) return
    if (address !== guest.getURL() || !Number.isFinite(position.left) || !Number.isFinite(position.top))
      return
    record(position)
  })
  // Loading a child's request again would lose the original opener,
  // resubmit a form or replace a document written by its parent.
  if (adopted) return
  // Chromium handles history entries and navigation itself, including
  // repeated visits to one URL. Only the selected entry issues a request.
  const source = handoff ?? saved
  if (saved && !handoff) liveKinds.get(guest)?.restore(saved.entries, saved.index)
  else if (reopening && !launch.transition && !handoff && webURL(url))
    liveKinds.get(guest)?.restore([{ url }], 0)
  if (source && (handoff || source.entries.length > 1)) {
    void history.restore({ entries: source.entries, index: source.index }).catch(() => {
      if (!guest.isDestroyed() && !guest.getURL() && !guest.isLoading())
        void loadDocument(guest, url).catch(() => {})
    })
    // Chromium restores the list synchronously but normally lets the
    // selected entry skip validation. Replace that pending load with a
    // normal reload before the first request can leave. Our saved entries
    // contain URLs and titles only. Leave live handoffs (including form
    // state) and Back / Forward traversals to Chromium.
    if (!handoff) guest.reload()
  } else {
    // A single page often has no saved history stack. A cold launch, a
    // discard or reopening a pin can still return it to a stale document.
    const recheck =
      !!webURL(url) &&
      (!!saved ||
        cold ||
        !!reopening ||
        !!launch.discard ||
        !!findPage(ctx.store.data, pageId)?.page.home)
    void loadDocument(guest, url, launch.transition, recheck).catch(() => {})
  }
}
