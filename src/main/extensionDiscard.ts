import type { Session, WebContents } from 'electron'
import { keepAlive } from '../shared/pageRetention'
import { webURL } from '../shared/urls'
import { findPage } from '../shared/workspace'
import { guestPreferences, launches } from './guestInfo'
import { protectedTabs } from './unload'
import { ownsPage } from './ownership'
import { fromGuest, send, type WindowContext } from './windows'
import { addExtensionMethod, extensionHost } from './extensionHost'
import { describeExtensionTab } from './extensionTabAccess'
import { autoDiscardable, retentionOwner } from './extensionRetention'
import type { requestTab } from './extensionWindows'
import { discardRequests, hasDiscard, type Swap } from './discardedPage'

function eligible(
  context: WindowContext,
  guest: WebContents,
  profileId: string,
  protectedIds: Set<string>,
) {
  if (
    !context.ready ||
    context.window.isDestroyed() ||
    guest.isDestroyed() ||
    !['browser', 'blank'].includes(context.options.mode) ||
    hasDiscard(guest) ||
    guest.isLoadingMainFrame() ||
    guest.isCurrentlyAudible() ||
    guest.isDevToolsOpened() ||
    guest.isCrashed()
  )
    return
  const source = launches.get(guest)
  const prefs = guestPreferences.get(guest.id)
  if (
    !source ||
    source.profileId !== profileId ||
    !ownsPage(context, source) ||
    !prefs ||
    prefs.active ||
    prefs.visible ||
    prefs.peekPage ||
    source.pageId === context.state.activePageId
  )
    return
  const match = findPage(context.store.data, source.pageId)
  if (!match || match.tab.sleeping || protectedIds.has(match.tab.id)) return
  const url = guest.getURL()
  if (!webURL(url) || match.page.url !== url) return
  const profile = context.store.data.profiles.find((p) => p.id === profileId)
  if (!profile || keepAlive(url, profile.activeSites)) return
  return source.pageId
}

// Recheck the live document after the sidebar has resolved the guest id.
// No page content or form values leave the original document.
export function authorizeDiscard(ctx: WindowContext, key: string) {
  const swap = discardRequests.get(key)
  if (
    !swap ||
    swap.authorized ||
    swap.context !== ctx ||
    !swap.session.extensions.getExtension(swap.extensionId)
  )
    return false
  const { retiring, profileId, pageId } = swap
  if (
    eligible(ctx, retiring, profileId, protectedTabs(ctx)) !== pageId ||
    retiring.getURL() !== swap.slot.url ||
    fromGuest(retiring) !== ctx
  )
    return false
  swap.authorized = true
  return true
}

export function bindDiscard(
  session: Session,
  profileId: string,
  candidates: () => WindowContext[],
  request: typeof requestTab,
) {
  const host = extensionHost(session)?.ctx
  if (!host) return
  const { store, router } = host
  addExtensionMethod(session, 'tabs.discard', async (extension, id, ...extra) => {
    if (
      extra.length ||
      (id !== undefined &&
        (typeof id !== 'number' || !Number.isInteger(id) || id < 0 || id > 0x7fffffff))
    )
      throw Error('Invalid tab ID.')
    const unavailable = () =>
      Error(
        id === undefined ? 'Cannot find a tab to discard.' : 'Cannot discard tab with id: ' + id + '.',
      )
    const explicit = typeof id === 'number' && store.getTabById(id)
    if (id !== undefined && (!explicit || explicit.isDestroyed()))
      throw Error('No tab with id: ' + id + '.')
    const available = new Set(candidates())
    const protections = new Map<WindowContext['store'], Set<string>>()
    let chosen: Swap | undefined
    for (const guest of explicit ? [explicit] : store.tabs) {
      if (guest.isDestroyed() || guest.session !== session || (!explicit && !autoDiscardable(guest)))
        continue
      const context = fromGuest(guest)
      if (!context || !available.has(context)) continue
      if ([...discardRequests.values()].some((swap) => swap.retiring === guest)) continue
      const guarded = protections.get(context.store) ?? protectedTabs(context)
      protections.set(context.store, guarded)
      const pageId = eligible(context, guest, profileId, guarded)
      const tab = store.tabDetailsCache.get(guest.id)
      if (!pageId || !tab || tab.active || tab.highlighted) continue
      const lastAccessed = typeof tab.lastAccessed === 'number' ? tab.lastAccessed : 0
      if (chosen && chosen.slot.lastAccessed <= lastAccessed) continue
      chosen = {
        context,
        profileId,
        pageId,
        session,
        extensionId: extension.id,
        retiring: guest,
        oldId: guest.id,
        retention: retentionOwner(guest),
        slot: {
          url: guest.getURL(),
          title: guest.getTitle(),
          lastAccessed,
          favIconUrl: typeof tab.favIconUrl === 'string' ? tab.favIconUrl : undefined,
        },
      }
    }
    if (!chosen) throw unavailable()
    const swap = chosen
    let ticket = ''
    try {
      const next = await request(swap.context, session, (key) => {
        ticket = key
        discardRequests.set(key, swap)
        send(swap.context, 'discardTab', {
          key,
          guestId: swap.oldId,
          profileId,
          pageId: swap.pageId,
          url: swap.slot.url,
        })
      })
      const details = store.tabDetailsCache.get(next.id)
      if (next !== swap.next || next.isDestroyed() || !details) throw unavailable()
      discardRequests.delete(ticket)
      router.broadcastEvent('tabs.onReplaced', next.id, swap.oldId)
      router.broadcastEvent(
        'tabs.onUpdated',
        next.id,
        { discarded: details.discarded, status: details.status },
        details,
      )
      return describeExtensionTab(next, extension)
    } catch {
      discardRequests.delete(ticket)
      swap.refresh?.()
      if (swap.removed) router.broadcastEvent('tabs.onRemoved', ...swap.removed)
      throw unavailable()
    }
  })
}
