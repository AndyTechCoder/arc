import { app, webContents, type Session, type WebContents } from 'electron'
import { isRtcPolicy, type RtcPolicy } from '../shared/rtcPolicy'

// Electron applies this renderer preference per WebContents. Register
// before the first navigation, including popups and background pages.
// A single listener avoids retaining a session for every private window.
const policies = new WeakMap<Session, RtcPolicy>()
let listening = false

function apply(page: WebContents, policy: RtcPolicy) {
  if (page.getWebRTCIPHandlingPolicy() !== policy) page.setWebRTCIPHandlingPolicy(policy)
}

export function setRtcPolicy(session: Session, value: RtcPolicy | undefined) {
  const policy = isRtcPolicy(value) ? value : 'default'
  if ((policies.get(session) ?? 'default') === policy) return
  if (!listening) {
    listening = true
    app.on('web-contents-created', (_, page) => {
      if (page.isDestroyed()) return
      const setting = policies.get(page.session)
      if (setting) apply(page, setting)
    })
  }
  if (policy === 'default') policies.delete(session)
  else policies.set(session, policy)

  // A change affects subsequent peer connections. Reloading all tabs
  // would interrupt calls and could lose unsaved work.
  for (const page of webContents.getAllWebContents()) {
    if (!page.isDestroyed() && page.session === session) apply(page, policy)
  }
}
