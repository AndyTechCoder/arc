import type { Session } from 'electron'
import { join } from 'node:path'
import type { Profile } from '../shared/types'

const sites = ['http://*/*', 'https://*/*']
const active = new WeakMap<Session, { dnt: boolean; gpc: boolean }>()

// Keep registration scoped to the session. A page sees the preference
// it loaded with. Changing a switch must not reload an edited document.
function signal(ses: Session, name: 'global-privacy-control' | 'do-not-track', on: boolean) {
  for (const type of ['frame', 'service-worker'] as const) {
    if (name === 'do-not-track' && type !== 'frame') continue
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

// Electron has one before-send listener per partition. Keep both
// choices independent, including requests from already open tabs.
export function siteRequests(
  ses: Session,
  profile: Pick<Profile, 'doNotTrack' | 'globalPrivacyControl'>,
) {
  const dnt = profile.doNotTrack === true
  const gpc = profile.globalPrivacyControl === true
  const prior = active.get(ses)
  if (dnt === !!prior?.dnt && gpc === !!prior?.gpc) return
  if (dnt !== !!prior?.dnt) signal(ses, 'do-not-track', dnt)
  if (gpc !== !!prior?.gpc) signal(ses, 'global-privacy-control', gpc)
  if (!dnt && !gpc) {
    ses.webRequest.onBeforeSendHeaders(null)
    active.delete(ses)
    return
  }
  ses.webRequest.onBeforeSendHeaders({ urls: sites }, ({ requestHeaders }, done) => {
    if (dnt) requestHeaders.DNT = '1'
    if (gpc) requestHeaders['Sec-GPC'] = '1'
    done({ requestHeaders })
  })
  active.set(ses, { dnt, gpc })
}
