import type { WebContents } from 'electron'
import type { PermissionRequest, Requests } from '../shared/bridge'
import { uid } from '../shared/workspace'
import { webURL } from '../shared/urls'
import { noteRequestChoice } from './quietRequests'
import { fromGuest, send, whenMoved, type WindowContext } from './windows'

type Question = Omit<PermissionRequest, 'id' | 'guestId'>
const pending = new Map<
  string,
  {
    guest: WebContents
    question: Question
    finish: (allow: boolean, save?: boolean) => void
    refresh: () => void
  }
>()

export function refreshQuestions(ctx: WindowContext) {
  for (const entry of pending.values())
    if (fromGuest(entry.guest)?.shared === ctx.shared) entry.refresh()
}

export function answerPermission(ctx: WindowContext, { id, allow, save }: Requests['permission'][0]) {
  const request = pending.get(id)
  if (!request || request.guest.isDestroyed() || fromGuest(request.guest) !== ctx) return
  if (!ctx.window.isFocused() || webURL(request.guest.getURL())?.origin !== request.question.origin)
    return request.finish(false)
  noteRequestChoice(request.guest.session, request.question.permission, allow)
  request.finish(allow, save)
}

export function cancelLinkQuestions(guest: WebContents) {
  for (const item of pending.values()) {
    const { application, protocol } = item.question
    if (item.guest === guest && (protocol || application)) item.finish(false)
  }
}

// A moved document may ask again from its new window. Never deliver
// an answer to a replacement document, even at the same origin.
export function askPermission(
  owner: WindowContext,
  guest: WebContents,
  question: Question,
  answer: (allow: boolean, save: boolean) => void,
  recheck: () => boolean | undefined,
) {
  const current = [...pending.values()].filter((item) => item.guest === guest)
  if (current.length >= 5 || (question.protocol && current.some((item) => item.question.protocol)))
    return answer(false, false)
  const id = uid()
  const finish = (allow: boolean, save = false) => {
    if (!pending.delete(id)) return
    clearTimeout(timeout)
    unregister()
    guest.off('destroyed', cancel)
    guest.off('did-start-navigation', navigating)
    if (!owner.window.isDestroyed()) send(owner, 'permissionClosed', id)
    if (guest.isDestroyed() || owner.window.isDestroyed() || fromGuest(guest) !== owner)
      return answer(false, false)
    answer(allow, save)
  }
  const cancel = () => finish(false)
  const navigating = (event: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (event.isMainFrame && !event.isSameDocument) cancel()
  }
  const timeout = setTimeout(cancel, 60_000)
  const unregister = whenMoved(guest, cancel)
  guest.once('destroyed', cancel)
  guest.on('did-start-navigation', navigating)
  const refresh = () => {
    const result = recheck()
    if (result !== undefined) finish(result)
  }
  pending.set(id, { guest, question, finish, refresh })
  send(owner, 'permission', { ...question, id, guestId: guest.id })
}
