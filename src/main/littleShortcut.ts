import { accelerator, littleShortcut } from '../shared/commands'
import { SystemShortcut, type ShortcutRegistry } from './systemShortcut'

// Chromium's Mac listener registers with Carbon and follows keyboard layout
// changes. Release only this command's own binding when editing shortcuts.
export class LittleShortcut {
  private readonly binding: SystemShortcut
  constructor(
    keys: ShortcutRegistry,
    private readonly mac: boolean,
    open: () => void,
  ) {
    this.binding = new SystemShortcut(keys, open)
  }
  set(enabled: boolean, shortcuts: Record<string, string>): boolean {
    const stroke = enabled && littleShortcut(shortcuts, this.mac)
    const next = stroke ? accelerator(stroke, this.mac) : undefined
    return this.binding.set(next) && (!enabled || !!next)
  }
}
