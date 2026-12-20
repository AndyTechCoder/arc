import { accelerator, littleShortcut } from '../shared/commands'

type Registry = Pick<Electron.GlobalShortcut, 'register' | 'unregister' | 'isRegistered'>

// Chromium's Mac listener registers with Carbon and follows keyboard layout
// changes. Release only this command's own binding when editing shortcuts.
export class LittleShortcut {
  private bound?: string
  constructor(
    private readonly keys: Registry,
    private readonly mac: boolean,
    private readonly open: () => void,
  ) {}

  set(enabled: boolean, shortcuts: Record<string, string>): boolean {
    const stroke = enabled && littleShortcut(shortcuts, this.mac)
    const next = stroke ? accelerator(stroke, this.mac) : undefined
    try {
      if (this.bound) {
        if (this.bound === next && this.keys.isRegistered(this.bound)) return true
        this.keys.unregister(this.bound)
        this.bound = undefined
      }
      if (!enabled) return true
      if (!next || this.keys.isRegistered(next)) return false
      if (
        !this.keys.register(next, () => {
          // An event may already have been dispatched by the window server.
          if (this.bound === next) this.open()
        })
      )
        return false
      this.bound = next
      return true
    } catch {
      // A valid in-app key may not be supported by the desktop service.
      return false
    }
  }
}
