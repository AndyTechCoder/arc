import { whenDestroyed, whenMoved, whenMainNavigation } from './windows'
import { defaultPriorityFor, switcherModifier } from '../shared/commands'
import { pageKeyTimeout, type PageKeyProbe } from '../shared/shortcutCode'
import { browserFullScreen } from './fullscreen'
import type { WebContents } from 'electron'
import { send, type WindowContext } from './windows'
import type { Requests } from '../shared/bridge'

type GuestInfo = Requests['guestInfo'][0]
const repeatable = new Set([
  'switcher',
  'reverseSwitcher',
  'nextTab',
  'previousTab',
  'cycleBackward',
  'cycleForward',
  'focusNextPane',
  'focusPreviousPane',
  'zoomIn',
  'zoomOut',
])

export function pageShortcuts(
  ctx: WindowContext,
  guest: WebContents,
  info: () => GuestInfo | undefined,
) {
  let token = 0
  const pending = new Map<
    number,
    {
      timer: NodeJS.Timeout
      offer?: NodeJS.Timeout
      finish: (handled: boolean) => void
      modifier?: string
      released?: boolean
    }
  >()
  // A fast tap can end while the site is still deciding whether to
  // consume the key. Remember only a pending switcher's own modifier.
  function release(key: string) {
    for (const entry of pending.values()) if (entry.modifier === key) entry.released = true
  }
  guest.ipc.on('arc:page-key-result', (event, id: number, handled: boolean) => {
    if (event.senderFrame === guest.mainFrame && typeof handled === 'boolean')
      pending.get(id)?.finish(handled)
  })
  const reset = () => {
    for (const { timer, offer } of pending.values()) {
      clearTimeout(timer)
      clearTimeout(offer)
    }
    pending.clear()
  }
  whenMoved(guest, (next) => {
    ctx = next
    reset()
  })
  whenMainNavigation(guest, (event) => {
    if (!event.isSameDocument) reset()
  })
  whenDestroyed(guest, reset)

  // Interrupting the web event here would prevent the website from ever
  // claiming its shortcut. Ignore the menu accelerator until we know.
  function dispatch(event: Electron.Event, input: Electron.Input, stroke: string, cmd: string) {
    const options = info()
    const escape = cmd === 'escape'
    const force = escape ? options?.confirmingPeek : options?.retry === stroke
    // Command-arrows double as Cocoa cursor and selection movement.
    // Give the focused field or page a chance to consume them first.
    const arrows = /^Mod\+Shift\+(?:Left|Right)$/.test(stroke)
    const editing = cmd === 'undo' || cmd === 'redo'
    const priority =
      arrows || editing
        ? 'web'
        : cmd === 'fullscreen' && process.platform === 'darwin' && browserFullScreen(ctx)
          ? 'browser'
          : (ctx.store.data.settings.priorities[cmd] ??
            defaultPriorityFor(cmd, process.platform === 'darwin'))
    const held = input.isAutoRepeat && !repeatable.has(cmd)
    if (!force && (priority === 'web' || priority === 'both')) {
      guest.setIgnoreMenuShortcuts(true)
      if (held) return
      const id = ++token
      const active = () =>
        !guest.isDestroyed() && !ctx.window.isDestroyed() && ctx.window.isFocused() && info()?.active
      // A slow site shouldn't hold back the second press. Keep listening
      // for its answer until the usual cutoff, but tie that answer to the
      // original prompt. Exit has a different confirmation in Peek.
      let offered = false
      const offer =
        priority === 'both' && !escape
          ? setTimeout(() => {
              if (id !== token || !active()) return
              offered = true
              send(ctx, 'pageKey', { guestId: guest.id, cmd, stroke, handled: true, offerId: id })
            }, 200)
          : undefined
      const finish = (handled: boolean) => {
        const test = pending.get(id)
        if (!test) return
        clearTimeout(test.timer)
        clearTimeout(test.offer)
        pending.delete(id)
        if (!active()) return
        if (handled && (priority === 'web' || offered || (!escape && id !== token))) return
        send(ctx, 'pageKey', {
          guestId: guest.id,
          cmd,
          stroke,
          handled,
          released: test.released,
          offerId: offered ? id : undefined,
        })
      }
      const modifier =
        cmd === 'switcher' || cmd === 'reverseSwitcher'
          ? switcherModifier(stroke, process.platform === 'darwin')
          : undefined
      pending.set(id, { timer: setTimeout(() => finish(true), pageKeyTimeout), offer, finish, modifier })
      guest.send('arc:page-key', {
        token: id,
        code: input.code,
        editing,
        shift: input.shift,
        control: input.control,
        meta: input.meta,
        alt: input.alt,
        repeat: input.isAutoRepeat,
      } satisfies PageKeyProbe)
      return
    }
    event.preventDefault()
    if (!held) {
      if (force) send(ctx, 'pageKey', { guestId: guest.id, cmd, stroke, handled: false })
      else send(ctx, 'command', cmd)
    }
  }
  return { dispatch, release }
}
