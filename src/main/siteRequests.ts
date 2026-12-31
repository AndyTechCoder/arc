import type { Session } from 'electron'
import { join } from 'node:path'
import type { Profile } from '../shared/types'

const sites = ['http://*/*', 'https://*/*']
const active = new WeakMap<
  Session,
  { dnt: boolean; gpc: boolean; blockPings: boolean; noReferrer: boolean }
>()

// Keep registration scoped to the session. A page sees the preference
// it loaded with. Changing a switch must not reload an edited document.
function signal(
  ses: Session,
  name: 'global-privacy-control' | 'do-not-track' | 'no-referrer',
  on: boolean,
) {
  for (const type of ['frame', 'service-worker'] as const) {
    if (name !== 'global-privacy-control' && type !== 'frame') continue
    const id = 'arc-' + name + '-' + type
    if (!on) ses.unregisterPreloadScript(id)
    else
      ses.registerPreloadScript({
        id,
        type,
        filePath: join(__dirname, name + '.cjs'),
        matches: sites,
      })
  }
}

// Electron has one before-send listener per partition. Keep these
// choices independent, including requests from already open tabs.
export function siteRequests(
  ses: Session,
  profile: Pick<Profile, 'doNotTrack' | 'globalPrivacyControl' | 'hyperlinkAuditing' | 'referrers'>,
  restricted?: (key: 'hyperlinkAuditingEnabled' | 'referrersEnabled' | 'doNotTrackEnabled') => boolean,
) {
  const dnt = profile.doNotTrack === true || !!restricted?.('doNotTrackEnabled')
  const gpc = profile.globalPrivacyControl === true
  const blockPings = profile.hyperlinkAuditing === false || !!restricted?.('hyperlinkAuditingEnabled')
  const noReferrer = profile.referrers === false || !!restricted?.('referrersEnabled')
  const prior = active.get(ses)
  if (
    dnt === !!prior?.dnt &&
    gpc === !!prior?.gpc &&
    blockPings === !!prior?.blockPings &&
    noReferrer === !!prior?.noReferrer
  )
    return
  if (dnt !== !!prior?.dnt) signal(ses, 'do-not-track', dnt)
  if (gpc !== !!prior?.gpc) signal(ses, 'global-privacy-control', gpc)
  if (noReferrer !== !!prior?.noReferrer) signal(ses, 'no-referrer', noReferrer)
  if (!dnt && !gpc && !blockPings && !noReferrer) {
    ses.webRequest.onBeforeSendHeaders(null)
    active.delete(ses)
    return
  }
  ses.webRequest.onBeforeSendHeaders(
    { urls: sites },
    ({ requestHeaders, resourceType, method }, done) => {
      // Blink calls both sendBeacon and <a ping> a ping. Only the latter
      // names a link target. Don't block ordinary page beacons or forms.
      if (
        blockPings &&
        resourceType === 'ping' &&
        method === 'POST' &&
        Object.keys(requestHeaders).some((name) => name.toLowerCase() === 'ping-to')
      ) {
        done({ cancel: true })
        return
      }
      // Strip the outgoing address even on redirects and explicitly
      // supplied fetch referrers. Leave Origin and CORS checks intact.
      if (noReferrer) {
        for (const key of Object.keys(requestHeaders))
          if (key.toLowerCase() === 'referer') delete requestHeaders[key]
      }
      if (dnt) requestHeaders.DNT = '1'
      if (gpc) requestHeaders['Sec-GPC'] = '1'
      done({ requestHeaders })
    },
  )
  active.set(ses, { dnt, gpc, blockPings, noReferrer })
}

// Apply the native document default as well as filtering requests. A
// page may override this header on an individual link or fetch, so the
// outgoing header check remains necessary.
export function frameReferrerPolicy(ses: Session, headers?: Record<string, string[]>) {
  if (!headers || !active.get(ses)?.noReferrer) return headers
  const result = { ...headers }
  for (const name of Object.keys(result))
    if (name.toLowerCase() === 'referrer-policy') delete result[name]
  result['Referrer-Policy'] = ['no-referrer']
  return result
}
