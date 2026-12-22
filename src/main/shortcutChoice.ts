import { whenDestroyed, whenMoved } from './windows'
import { defaultPriorityFor } from '../shared/commands'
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
  const pending = new Map<number, { timer: NodeJS.Timeout; finish: (handled: boolean) => void }>()
  guest.ipc.on('arc:page-key-result', (event, id: number, handled: boolean) => {
    if (event.senderFrame === guest.mainFrame && typeof handled === 'boolean')
      pending.get(id)?.finish(handled)
  })
  const reset = () => {
    for (const { timer } of pending.values()) clearTimeout(timer)
    pending.clear()
  }
  whenMoved(guest, (next) => {
    ctx = next
    reset()
  })
  guest.on('did-start-navigation', (event) => {
    if (event.isMainFrame && !event.isSameDocument) reset()
  })
  whenDestroyed(guest, reset)

  // Interrupting the web event here would prevent the website from ever
  // claiming its shortcut. Ignore the menu accelerator until we know.
  return (event: Electron.Event, input: Electron.Input, stroke: string, cmd: string) => {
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
        : escape && options?.peekPage
          ? 'both'
          : cmd === 'fullscreen' && process.platform === 'darwin' && browserFullScreen(ctx)
            ? 'browser'
            : (ctx.store.data.settings.priorities[cmd] ??
              defaultPriorityFor(cmd, process.platform === 'darwin'))
    const held = input.isAutoRepeat && !repeatable.has(cmd)
    if (!force && (priority === 'web' || priority === 'both')) {
      guest.setIgnoreMenuShortcuts(true)
      if (held) return
      const id = ++token
      const finish = (handled: boolean) => {
        const test = pending.get(id)
        if (!test) return
        clearTimeout(test.timer)
        pending.delete(id)
        if (guest.isDestroyed() || !ctx.window.isFocused() || !info()?.active) return
        if (handled && priority === 'web') return
        send(ctx, 'pageKey', { guestId: guest.id, cmd, stroke, handled })
      }
      pending.set(id, { timer: setTimeout(() => finish(true), 500), finish })
      guest.send('arc:page-key', { token: id, code: input.code, editing })
      return
    }
    if (!escape || force) event.preventDefault()
    if (!held) {
      if (force) send(ctx, 'pageKey', { guestId: guest.id, cmd, stroke, handled: false })
      else send(ctx, 'command', cmd)
    }
  }
}
