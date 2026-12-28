export type ShortcutRegistry = Pick<Electron.GlobalShortcut, 'register' | 'unregister' | 'isRegistered'>

// Own one OS registration, never an accelerator used by another command.
// The window server may still deliver a queued press after unregistering.
// Compare the registration itself, even when the next key is identical.
export class SystemShortcut {
  private bound?: { key: string }
  constructor(
    private readonly keys: ShortcutRegistry,
    private readonly run: () => void,
  ) {}

  set(key?: string) {
    try {
      if (this.bound) {
        const previous = this.bound
        if (previous.key === key && this.keys.isRegistered(previous.key)) return true
        this.bound = undefined
        this.keys.unregister(previous.key)
      }
      if (!key) return true
      if (this.keys.isRegistered(key)) return false
      const binding = { key }
      if (
        !this.keys.register(key, () => {
          if (this.bound === binding) this.run()
        })
      )
        return false
      this.bound = binding
      return true
    } catch {
      // A valid in-app key may not be supported by this desktop.
      return false
    }
  }
}
