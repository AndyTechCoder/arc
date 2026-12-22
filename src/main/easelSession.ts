import { session, type Session, type WebPreferences } from 'electron'
import type { WindowContext } from './windows'
import { installBlocker } from './filters'

// A single foreground player or offscreen capture owns its session until
// the last WebContents is gone. Reuse it only after cleanup succeeds.
const available: Session[] = []

export function isolatedSession(ctx: WindowContext, profileId: string) {
  let ses = available.pop()
  if (!ses) {
    ses = session.fromPartition('easel-' + crypto.randomUUID(), { cache: false })
    ses.setPermissionRequestHandler((_wc, _name, allow) => allow(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setDevicePermissionHandler(() => false)
    ses.setDisplayMediaRequestHandler((_request, reply) => reply({}))
    ses.on('will-download', (event) => event.preventDefault())
  }
  installBlocker(ses, ctx.store, profileId)
  return ses
}

export function release(ses: Session) {
  ses.webRequest.onBeforeRequest(null)
  ses.webRequest.onHeadersReceived(null)
  void Promise.all([ses.closeAllConnections(), ses.clearData(), ses.clearAuthCache(), ses.clearCache()])
    .then(() => {
      if (available.length < 8) available.push(ses)
    })
    .catch(() => {})
}

export function easelPreferences(partition: Session): WebPreferences {
  return {
    session: partition,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    nodeIntegrationInWorker: false,
    webviewTag: false,
    disableDialogs: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    devTools: false,
    autoplayPolicy: 'user-gesture-required',
    navigateOnDragDrop: false,
  }
}
