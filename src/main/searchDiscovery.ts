import { randomUUID } from 'node:crypto'
import { app, type WebContents } from 'electron'
import { produceWithPatches } from 'immer'
import { upsertSearch, validateSearch } from '../shared/search'
import { descriptionURL, searchHomepage } from '../shared/searchDiscovery'
import type { Requests } from '../shared/bridge'
import { guestPreferences } from './guestInfo'
import { readDescription } from './searchDescription'
import type { SearchOffers } from './searchOffers'
import { broadcast, fromGuest, whenMainCommit, type WindowContext } from './windows'

function eligible(guest: WebContents) {
  const owner = fromGuest(guest)
  const info = guestPreferences.get(guest.id)
  if (
    !owner ||
    owner.options.mode !== 'browser' ||
    owner.shieldPages ||
    !info?.active ||
    !info.visible ||
    info.peekPage ||
    owner.window.isMinimized()
  )
    return
  const site = searchHomepage(guest.getURL())
  if (!site) return
  return { owner, site }
}

export function scanSearch(guest: WebContents) {
  if (eligible(guest)) guest.send('arc:check-search')
}

export function watchSearch(guest: WebContents, profileId: string) {
  let pending:
    { token: string; origin: string; finish: NonNullable<ReturnType<SearchOffers['begin']>> } | undefined
  whenMainCommit(guest, () => {
    pending = undefined
  })
  guest.on('dom-ready', () => scanSearch(guest))
  guest.ipc.handle('arc:search-link', (event, href: unknown) => {
    if (event.senderFrame !== guest.mainFrame || pending) return
    const current = eligible(guest)
    if (!current || descriptionURL(current.site.origin, href) !== href || typeof href !== 'string')
      return
    const { owner, site } = current
    const p = owner.store.data.profiles.find((p) => p.id === profileId)
    const finish = p && owner.library.offers.begin(p, site.origin)
    if (!finish) return
    pending = { token: randomUUID(), origin: site.origin, finish }
    return pending.token
  })
  guest.ipc.on('arc:search-description', (event, token: unknown, xml: unknown) => {
    if (!pending || event.senderFrame !== guest.mainFrame || token !== pending.token) return
    const { finish, origin } = pending
    pending = undefined
    const current = eligible(guest)
    if (current?.site.origin !== origin) return
    const { store } = current.owner
    const profile = store.data.profiles.find((p) => p.id === profileId)
    if (!profile) return
    const entry = readDescription(xml, origin, app.getLocale())
    if (!entry) return
    try {
      if (finish(profile, entry)) broadcast(store, 'searchOffersChanged', profileId)
    } catch {
      // A locked or full Library cannot save the suggestion. Leave the
      // active page and its navigation untouched.
    }
  })
}

export function searchOffers(ctx: WindowContext, { profileId }: Requests['searchOffers'][0]) {
  if (!['browser', 'settings'].includes(ctx.options.mode)) return []
  const { store, library } = ctx
  const p = store.data.profiles.find((p) => p.id === profileId)
  if (!p) return []
  return library.offers.list(p)
}

export function reviewSearchOffer(ctx: WindowContext, action: Requests['reviewSearchOffer'][0]) {
  const { store, library } = ctx
  const { profileId } = action
  const offers = searchOffers(ctx, { profileId })
  // The ID is random and immutable. Never accept a replacement URL or
  // title from the requesting window, or revive a deleted offer.
  const offer = offers.find((s) => s.id === action.id)
  const p = store.data.profiles.find((p) => p.id === profileId)
  if (!offer || !p) return false
  if (action.op === 'activate') {
    const active = { ...offer }
    delete active.inactive
    if (typeof validateSearch(p, active) === 'string') return false
    const [, patches] = produceWithPatches(store.data, (data) => {
      const profile = data.profiles.find((p) => p.id === profileId)
      if (profile) upsertSearch(profile, active)
    })
    if (!patches.length || store.commit(store.revision, patches)) return false
    broadcast(store, 'patch', { revision: store.revision, patches })
  } else if (action.op !== 'dismiss') return false
  library.offers.dismiss(profileId, offer.id)
  broadcast(store, 'searchOffersChanged', profileId)
  return true
}
