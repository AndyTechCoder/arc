// File notices and local edits have their own path. This clock only
// compensates for missed file-provider notices in a foreground session.
const rescan = 12000
const quiet = 60000

export class ForegroundChecks {
  private timer?: NodeJS.Timeout
  private last = Date.now()
  private active = false

  constructor(
    private readonly idleSeconds: () => number,
    private readonly request: () => void,
  ) {}

  foreground(active: boolean) {
    if (active === this.active) return
    this.active = active
    clearTimeout(this.timer)
    if (active) this.plan()
  }

  inspected() {
    this.last = Date.now()
    if (this.active) this.plan()
  }

  private plan() {
    clearTimeout(this.timer)
    // An app switch should not postpone the fallback check or cause one
    // on every switch between browser windows. Handle clock changes too.
    const age = Date.now() - this.last
    this.arm(age < 0 ? 0 : Math.max(0, rescan - age))
  }

  private arm(delay: number) {
    this.timer = setTimeout(() => {
      if (!this.active) return
      if (this.idleSeconds() >= quiet / 1000) {
        this.arm(quiet)
        return
      }
      this.inspected()
      this.request()
    }, delay)
    this.timer.unref()
  }
}
