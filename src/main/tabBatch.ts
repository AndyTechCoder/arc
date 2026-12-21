import { produceWithPatches } from 'immer'
import type { Requests } from '../shared/bridge'
import { localFile } from '../shared/localFile'
import { webURL } from '../shared/urls'
import { descendants, locate, profileFor, resetPage, tabById } from '../shared/workspace'
import { previewGuest } from './ownership'
import { confirmPages } from './unload'
import { broadcast, send, windows, type WindowContext } from './windows'

export function muteTabs(source: WindowContext, { profileId, mute }: Requests['muteTabs'][0]) {
  if (
    source.options.mode === 'settings' ||
    typeof mute !== 'boolean' ||
    !source.store.data.profiles.some((p) => p.id === profileId)
  )
    return
  for (const window of windows.values()) {
    if (!window.ready || window.shared !== source.shared || window.options.mode === 'settings') continue
    if (
      (window.options.mode === 'incognito' || source.options.mode === 'incognito') &&
      window !== source
    )
      continue
    // Each document has a single owner, including a card in another
    // window. No list of private or ordinary URLs needs to leave it.
    send(window, 'muteTabs', { profileId, mute })
  }
}

export async function resetPins(
  context: WindowContext,
  { spaceId, tabId, pageId }: Requests['resetPins'][0],
) {
  if (context.options.mode !== 'browser') return
  const { store } = context
  const data = store.data
  const space = data.spaces.find((s) => s.id === spaceId)
  if (!space || (tabId !== undefined && (!tabId || locate(data, tabId, spaceId)?.spaceId !== spaceId)))
    return
  if (pageId !== undefined && (!tabId || !pageId)) return
  const profile = profileFor(data, space)
  const ids = tabId ? [tabId] : [...profile.favorites, ...descendants(data, space.pinned)]
  const asleep: { tabId: string; index: number }[] = []
  const pending: string[] = []
  const live: { guest: NonNullable<ReturnType<typeof previewGuest>>; url: string }[] = []
  for (const id of ids) {
    const tab = tabById(data, id)
    if (!tab) continue
    for (const [index, page] of tab.pages.entries()) {
      if ((pageId && page.id !== pageId) || !page.home || page.url === page.home.url) continue
      const guest = previewGuest(context, page.id, profile.id)
      if (guest && webURL(page.home.url) && !localFile(page.url)) {
        // Chromium owns navigation and its unload prompt. Wait for the
        // real navigation event to change the title, address and history.
        live.push({ guest, url: page.home.url })
      } else {
        if (guest) pending.push(page.id)
        asleep.push({ tabId: id, index })
      }
    }
  }
  // An internal page or a different document session cannot use loadURL.
  if (
    pending.length &&
    (!(await confirmPages(context, pending)) || store.data !== data || context.window.isDestroyed())
  )
    return
  if (asleep.length) {
    // One workspace edit, even for thousands of imported pins. Never
    // create guests for tabs that have not been opened yet.
    const [, patches] = produceWithPatches(data, (d) => {
      for (const row of asleep) {
        const page = tabById(d, row.tabId)?.pages[row.index]
        if (page) resetPage(page)
      }
    })
    if (patches.length) {
      if (store.commit(store.revision, patches)) return
      broadcast(store, 'patch', { revision: store.revision, patches })
    }
  }
  for (const { guest, url } of live)
    if (!guest.isDestroyed())
      void guest.loadURL(url).catch(() => {
        /* Canceled navigation and load errors are handled by the page. */
      })
}
