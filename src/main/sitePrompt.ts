import type { WebContents, WebFrameMain } from 'electron'
import { promptLimit } from '../shared/bridge'
import { permitsPrompt } from '../shared/sitePrompt'
import { webURL } from '../shared/urls'
import { uid } from '../shared/workspace'
import { askPrompt } from './sheets'
import { hostOfGuest, type WindowContext } from './windows'

// Hold only the decision for the incoming top-level response. A redirect,
// failed navigation or subframe must not change the active document's policy.
const incoming = new WeakMap<WebContents, { url: string; allowed: boolean }>()
export function promptPolicy(guest: WebContents, url: string, headers?: Record<string, string[]>) {
  incoming.set(guest, { url: url.split('#')[0], allowed: permitsPrompt(headers) })
}

export function watchPrompts(
  guest: WebContents,
  pageId: string,
  owner: () => WindowContext | undefined,
) {
  let page = { allowed: false, shown: false, silence: false }
  guest.on('did-navigate', (_, url) => {
    const policy = incoming.get(guest)
    incoming.delete(guest)
    page = {
      allowed: !!policy?.allowed && policy.url === url.split('#')[0],
      shown: false,
      silence: false,
    }
  })
  // This is the one synchronous API on the website. Only the requesting
  // document waits. The main process and browser UI stay asynchronous.
  guest.ipc.on('arc:site-prompt', (event, question: unknown, initial: unknown) => {
    async function prompt(frame: WebFrameMain | null) {
      const current = page
      if (
        !current.allowed ||
        current.silence ||
        guest.isDestroyed() ||
        !frame ||
        frame !== guest.mainFrame ||
        frame.isDestroyed() ||
        typeof question !== 'string' ||
        typeof initial !== 'string' ||
        question.length > promptLimit ||
        initial.length > promptLimit
      )
        return null
      const origin = webURL(frame.url)?.origin
      const ctx = owner()
      if (!origin || frame.origin !== origin || !ctx) return null
      const repeat = current.shown
      current.shown = true
      const answer = await askPrompt(
        ctx,
        {
          kind: 'prompt',
          id: uid(),
          guestId: guest.id,
          pageId,
          origin,
          message: question,
          initial,
          repeat,
        },
        guest,
      )
      if (
        page !== current ||
        guest.isDestroyed() ||
        frame.isDestroyed() ||
        guest.mainFrame !== frame ||
        frame.origin !== origin ||
        owner() !== ctx ||
        ctx.window.isDestroyed() ||
        hostOfGuest(guest) !== ctx.window.webContents
      )
        return null
      if (answer.silence) current.silence = true
      return answer.choice === 'accept' ? (answer.value ?? '') : null
    }
    void prompt(event.senderFrame).then(
      (value) => {
        event.returnValue = value
      },
      () => {
        event.returnValue = null
      },
    )
  })
}
