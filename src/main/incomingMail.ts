import { clipboard } from 'electron'
import { incomingEmail } from '../shared/appLinks'
import { defaultHandler, handleProtocol } from '../shared/protocolHandlers'
import { appKit } from './appKit'
import { askApplication } from './browserQuestions'
import { send, type WindowContext } from './windows'

type Message = NonNullable<ReturnType<typeof incomingEmail>>
const queues = new WeakMap<WindowContext, Message[]>()

function provider(ctx: WindowContext) {
  const { spaces, profiles, onboarded } = ctx.store.data
  const space = spaces.find((item) => item.id === ctx.state.spaceId)
  const profile = space && profiles.find((item) => item.id === space.profileId)
  const handler = onboarded && profile && defaultHandler(profile, 'mailto')
  if (!space || !profile || !handler) return
  return { spaceId: space.id, profile, handler }
}

async function offer(ctx: WindowContext, message: Message) {
  const { href, recipients } = message
  const selected = provider(ctx)
  const destination = selected && handleProtocol(selected.profile, href)
  const host = selected && new URL(selected.handler.origin).host
  const name = selected?.profile.name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 70)
  const mail = appKit?.openAppleMail
  const detail = selected
    ? 'The website will receive the entire email link in the “' +
      name +
      '” Profile, including any subject and message. The page can appear in History.'
    : 'This Profile has no default email website. Choose one in Site settings under Protocol handlers.'
  const { response } = await askApplication(ctx.window, {
    type: 'question',
    message: selected
      ? 'Open this email link in ' + host + '?'
      : mail
        ? 'Open this email link in Mail?'
        : 'Copy this email link?',
    detail: (recipients ? 'To ' + recipients + '\n\n' : '') + detail,
    buttons: ['Cancel', selected ? 'Open' : mail ? 'Open in Mail' : 'Copy Link'],
    cancelId: 0,
    defaultId: 0,
  })
  if (response !== 1 || ctx.window.isDestroyed()) return
  if (!selected) {
    if (mail) {
      if (!(await mail(href))) send(ctx, 'toast', 'Couldn’t open Mail.')
    } else {
      clipboard.writeText(href)
      send(ctx, 'toast', 'Copied email link.')
    }
    return
  }
  // Another window can replace the default or move this Space between
  // Profiles while the sheet is up. Approval applies to this choice only.
  const current = provider(ctx)
  if (
    !destination ||
    !current ||
    current.spaceId !== selected.spaceId ||
    current.profile.id !== selected.profile.id ||
    current.handler.url !== selected.handler.url ||
    handleProtocol(current.profile, href) !== destination
  ) {
    send(ctx, 'toast', 'Your email settings changed. Open the link again.')
    return
  }
  send(ctx, 'link', {
    url: destination,
    where: 'foreground',
    spaceId: current.spaceId,
    email: { profileId: current.profile.id, template: current.handler.url },
  })
}

// A cold start can deliver open-url before the window, renderer or
// sidebar is ready. Keep a short in-memory queue, never a saved draft.
export function receiveEmail(ctx: WindowContext, message: Message) {
  if (ctx.options.mode !== 'browser' || ctx.window.isDestroyed()) return
  const pending = queues.get(ctx)
  if (pending) {
    if (pending.length < 8) pending.push(message)
    return
  }
  const queue = [message]
  queues.set(ctx, queue)
  const next = () => {
    if (ctx.window.isDestroyed() || !queue.length) {
      queues.delete(ctx)
      return
    }
    if (!ctx.ready) {
      ctx.queue.push(next)
      return
    }
    if (ctx.firstPaint) {
      ctx.window.once('show', () => setImmediate(next))
      return
    }
    if (ctx.window.isMinimized()) ctx.window.restore()
    ctx.window.show()
    void offer(ctx, queue[0])
      .catch(() => send(ctx, 'toast', 'Couldn’t open this email link.'))
      .finally(() => {
        queue.shift()
        next()
      })
  }
  next()
}
