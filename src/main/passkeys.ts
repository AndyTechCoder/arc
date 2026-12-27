import { webContents, type Session, type WebContents } from 'electron'
import { passkeyAccount } from './passkeyAccount'
import { passkeyWindow } from './signInWindow'
import type { SignInSheet } from './signInSheet'

const sessions = new WeakSet<Session>()
const pages = new WeakMap<WebContents, SignInSheet>()

// Electron dispatches this event after a discoverable credential request.
// Keep the opaque choices inside main. The partitioned sheet receives
// only the site and two human-readable labels and returns a row number.
export function watchPasskeys(guest: WebContents, present: SignInSheet) {
  pages.set(guest, present)
  const session = guest.session
  if (sessions.has(session)) return
  sessions.add(session)
  session.on('select-webauthn-account', (_, { frame, relyingPartyId, accounts }, reply) => {
    if (!frame || frame.detached) return reply()
    const source = webContents.fromFrame(frame)
    if (!source || source.isDestroyed() || source.session !== session || source.mainFrame !== frame)
      return reply()
    const show = pages.get(source)
    const prompt = show && passkeyAccount(source.getURL(), relyingPartyId, accounts)
    if (!prompt || !show || prompt.origin !== frame.origin) return reply()
    const opened = show<number>(
      'passkey',
      prompt.origin,
      (win, _id, signal) => passkeyWindow(win, prompt, signal),
      (index) => {
        if (
          index === undefined ||
          !Number.isInteger(index) ||
          !accounts[index] ||
          frame.detached ||
          source.mainFrame !== frame ||
          frame.origin !== prompt.origin
        )
          return reply()
        reply(accounts[index].credentialId)
      },
    )
    if (!opened) reply()
  })
}
