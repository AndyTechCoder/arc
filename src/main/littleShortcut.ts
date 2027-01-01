import { accelerator, littleShortcut } from '../shared/commands'
import { SystemShortcut, type ShortcutRegistry } from './systemShortcut'

export type ReserveLittle = (
  enabled: boolean,
  shortcuts: Record<string, string>,
) => ((saved: boolean) => void) | undefined

// Chromium's Mac listener registers with Carbon and follows keyboard layout
// changes. Release only this command's own binding when editing shortcuts.
export class LittleShortcut {
  private binding: SystemShortcut
  constructor(
    private readonly keys: ShortcutRegistry,
    private readonly mac: boolean,
    private readonly open: () => void,
  ) {
    this.binding = new SystemShortcut(keys, open)
  }
  // A switch changes the sidebar and the system-wide shortcut together.
  // Reserve the new combination without releasing or activating anything
  // until the synchronous sidebar write succeeds. A queued press from a
  // discarded reservation cannot open a window later.
  reserve: ReserveLittle = (enabled, shortcuts) => {
    const next = new SystemShortcut(this.keys, () => {
      if (this.binding === next) this.open()
    })
    if (enabled) {
      const stroke = littleShortcut(shortcuts, this.mac)
      if (!stroke || !next.set(accelerator(stroke, this.mac))) return
    }
    const previous = this.binding
    let settled = false
    return (saved) => {
      if (settled) return
      settled = true
      if (saved && this.binding === previous) {
        this.binding = next
        previous.set()
      } else next.set()
    }
  }
  set(enabled: boolean, shortcuts: Record<string, string>): boolean {
    const stroke = enabled && littleShortcut(shortcuts, this.mac)
    const next = stroke ? accelerator(stroke, this.mac) : undefined
    return this.binding.set(next) && (!enabled || !!next)
  }
}
