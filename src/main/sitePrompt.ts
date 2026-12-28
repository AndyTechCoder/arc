import type { WebContents, WebFrameMain } from 'electron'
import { promptLimit, type SitePrompt } from '../shared/bridge'
import { permitsPrompt } from '../shared/sitePrompt'
import { webURL } from '../shared/urls'
import { uid } from '../shared/workspace'
import { askPrompt, cancelSheet } from './sheets'
import { whenMainCommit, hostOfGuest, type WindowContext } from './windows'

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
  whenMainCommit(guest, (url) => {
    const policy = incoming.get(guest)
    incoming.delete(guest)
    page = {
      allowed: !!policy?.allowed && policy.url === url.split('#')[0],
      shown: false,
      silence: false,
    }
  })
  // Chromium enforces allow-modals and frame restrictions itself for
  // alert and confirm. The preload's prompt shim must enforce the response
  // policy too. All three share the current document's repeat control.
  async function ask(
    frame: WebFrameMain | null,
    mode: SitePrompt['mode'],
    message: unknown,
    initial: unknown,
    signal?: AbortSignal,
  ) {
    const current = page
    if (
      current.silence ||
      signal?.aborted ||
      guest.isDestroyed() ||
      !frame ||
      frame.isDestroyed() ||
      (mode === 'prompt' && (!current.allowed || frame !== guest.mainFrame)) ||
      typeof message !== 'string' ||
      typeof initial !== 'string' ||
      initial.length > promptLimit
    )
      return null
    const top = guest.mainFrame
    const origin = webURL(top.url)?.origin
    const ctx = owner()
    if (!origin || frame.top !== top || top.origin !== origin || frame.origin !== origin || !ctx)
      return null
    const id = uid()
    const repeat = current.shown
    current.shown = true
    const cancel = () => cancelSheet(ctx, id)
    signal?.addEventListener('abort', cancel, { once: true })
    try {
      const answer = await askPrompt(
        ctx,
        {
          kind: 'prompt',
          mode,
          id,
          guestId: guest.id,
          pageId,
          origin,
          message: message.slice(0, promptLimit),
          initial,
          repeat,
        },
        guest,
      )
      if (
        signal?.aborted ||
        page !== current ||
        guest.isDestroyed() ||
        frame.isDestroyed() ||
        guest.mainFrame !== top ||
        frame.top !== top ||
        top.origin !== origin ||
        frame.origin !== origin ||
        owner() !== ctx ||
        ctx.window.isDestroyed() ||
        hostOfGuest(guest) !== ctx.window.webContents
      )
        return null
      if (answer.silence) current.silence = true
      return answer.choice === 'accept' ? (answer.value ?? '') : null
    } finally {
      signal?.removeEventListener('abort', cancel)
    }
  }

  watchBrowserDialogs(guest, ask)
  guest.ipc.on('arc:site-prompt', (event, question: unknown, initial: unknown) => {
    void ask(event.senderFrame, 'prompt', question, initial).then(
      (value) => {
        event.returnValue = value
      },
      () => {
        event.returnValue = null
      },
    )
  })
}

type BrowserDialog = {
  frame: WebFrameMain
  dialogType: 'alert' | 'confirm' | 'prompt'
  messageText: string
}

// Electron 45 installs one internal handler which calls showMessageBox.
// Intercept only this guest, never patch dialog globally. Keeping the
// Blink entry points preserves native argument conversion, sandbox rules,
// and cancellation when Chromium tears down a waiting document. If an
// Electron upgrade changes the hook, leave its own UI in charge.
function watchBrowserDialogs(
  guest: WebContents,
  ask: (
    frame: WebFrameMain,
    mode: 'confirm' | 'alert',
    message: string,
    initial: string,
    signal: AbortSignal,
  ) => Promise<string | null>,
) {
  const events: NodeJS.EventEmitter = guest
  const handlers = events.rawListeners('-run-dialog')
  if (handlers.length !== 1 || !events.listenerCount('-cancel-dialogs')) return
  const active = new Set<AbortController>()
  events.removeListener('-run-dialog', handlers[0] as (...args: unknown[]) => void)
  events.on('-cancel-dialogs', () => {
    for (const controller of active) controller.abort()
    active.clear()
  })
  events.on('-run-dialog', (info: BrowserDialog, reply: (ok: boolean, value: string) => void) => {
    if (info.dialogType !== 'alert' && info.dialogType !== 'confirm') return reply(false, '')
    const controller = new AbortController()
    active.add(controller)
    const finish = (value: string | null) => {
      active.delete(controller)
      if (!controller.signal.aborted && !guest.isDestroyed()) reply(value !== null, '')
    }
    void ask(info.frame, info.dialogType, info.messageText, '', controller.signal).then(finish, () =>
      finish(null),
    )
  })
}
