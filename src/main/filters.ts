import { FiltersEngine, Request } from '@ghostery/adblocker'
import type { Session } from 'electron'
import type { WorkspaceStore } from './storage'

// A small offline set is available even on the first launch. EasyList and
// EasyPrivacy can be refreshed explicitly without sending browsing history.
const baseline = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'adnxs.com',
  'adsrvr.org',
  'adform.net',
  'amazon-adsystem.com',
  'criteo.com',
  'criteo.net',
  'scorecardresearch.com',
  'taboola.com',
  'outbrain.com',
  'adroll.com',
  'pubmatic.com',
  'rubiconproject.com',
  'moatads.com',
  'advertising.com',
  'casalemedia.com',
  'zedo.com',
  'openx.net',
  'smartadserver.com',
  'quantserve.com',
  'ads.twitter.com',
  'connect.facebook.net/en_US/fbevents.js',
  'bat.bing.com',
  'analytics.tiktok.com',
  'hotjar.com',
  'google-analytics.com',
  'analytics.google.com',
  'pixel.wp.com',
  'pixel.facebook.com',
  'px.ads.linkedin.com',
  'ads.yahoo.com',
  'ads.reddit.com',
]
  .map((host) => '||' + host + '^$third-party')
  .join('\n')
let blocker = FiltersEngine.parse(baseline, { loadCosmeticFilters: false })

export function loadFilters(text: string) {
  blocker = FiltersEngine.parse(baseline + '\n' + text, { loadCosmeticFilters: false })
}

export function installBlocker(ses: Session, store: WorkspaceStore, profileId: string) {
  ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (request, callback) => {
    if (request.resourceType === 'mainFrame' || !store.data.settings.blockAds) return callback({})
    const site = request.webContents?.getURL() || request.referrer
    const origin = URL.parse(site)?.origin
    const profile = store.data.profiles.find((profile) => profile.id === profileId)
    if (origin && profile?.sites[origin]?.blockAds === false) return callback({})
    const check = Request.fromRawDetails({
      url: request.url,
      sourceUrl: site,
      type: request.resourceType,
    })
    callback({ cancel: blocker.match(check).match })
  })
}
