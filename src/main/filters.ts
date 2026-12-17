import { FiltersEngine, Request } from '@ghostery/adblocker'
import type { FeaturesUpdate } from '@ghostery/adblocker-content'
import type { Session, WebContents } from 'electron'
import { readFileSync } from 'node:fs'
import { isIP } from 'node:net'
import { join } from 'node:path'
import { webURL } from '../shared/urls'
import type { WorkspaceStore } from './storage'

type List = 'ads' | 'fanboy' | 'adguard'
const indexes = new Map<List, FiltersEngine>()
function index(name: List) {
  let engine = indexes.get(name)
  if (!engine) {
    const file = readFileSync(join(__dirname, 'filters', name + '.bin'))
    engine = FiltersEngine.deserialize(new Uint8Array(file))
    indexes.set(name, engine)
  }
  return engine
}

// Keep the cookie lists independent of both the advertising preference and
// a site's exception. Incognito sessions pass their own in-memory store.
function active(store: WorkspaceStore, profileId: string, origin?: string) {
  const { profiles, settings } = store.data
  const lists: FiltersEngine[] = []
  if (
    settings.blockAds &&
    (!origin || profiles.find((p) => p.id === profileId)?.sites[origin]?.blockAds !== false)
  )
    lists.push(index('ads'))
  if (settings.blockCookieBanners) lists.push(index('fanboy'), index('adguard'))
  return lists
}

export function installBlocker(ses: Session, store: WorkspaceStore, profileId: string) {
  ses.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (request, callback) => {
      if (request.resourceType === 'mainFrame') return callback({})
      let cancel = false
      try {
        const contents = request.webContents
        const site = (contents && !contents.isDestroyed() && contents.getURL()) || request.referrer
        const lists = active(store, profileId, webURL(site)?.origin)
        if (lists.length) {
          const check = Request.fromRawDetails({
            url: request.url,
            sourceUrl: webURL(request.referrer)?.href ?? site,
            type: request.resourceType,
          })
          cancel = lists.some((engine) => engine.match(check).match)
        }
      } catch (error) {
        // A bad index must not strand Chromium's network callback.
        console.warn('Could not apply request filters', error)
      }
      callback({ cancel })
    },
  )
}

// Only return local CSS to the isolated preload of the original document.
// Never execute scriptlets, redirects or HTML rewrites from subscriptions.
export function applyPageFilters(guest: WebContents, store: WorkspaceStore, profileId: string) {
  guest.ipc.handle('arc:page-filters', (event, features?: FeaturesUpdate) => {
    if (guest.isDestroyed() || !event.senderFrame || event.senderFrame !== guest.mainFrame) return null
    const page = webURL(event.senderFrame.url)
    if (!page || isIP(page.hostname.replace(/^\[|\]$/g, ''))) return null
    const lists = active(store, profileId, page.origin)
    if (!lists.length) return null
    const url = page.href
    const { hostname, domain } = Request.fromRawDetails({ url, type: 'mainFrame' })
    const css = lists.map(
      (engine) =>
        engine.getCosmeticsFilters({
          url,
          hostname,
          domain,
          classes: features?.classes,
          ids: features?.ids,
          hrefs: features?.hrefs,
          getBaseRules: !features,
          getRulesFromHostname: !features,
          getRulesFromDOM: !!features,
          getExtendedRules: false,
          getInjectionRules: false,
        }).styles,
    )
    return css.filter(Boolean).join('\n')
  })
}
