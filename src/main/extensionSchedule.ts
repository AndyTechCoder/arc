import type { Extension, Session } from 'electron'
import type { StoreUpdateStatus } from '../shared/bridge'
import { broadcast, type WindowContext } from './windows'
import { updateDirectory, updateStorePackage } from './extensionUpdate'
import { refreshExtensions } from './extensionIndex'
import { reconcileSearch } from './extensionSearch'

type Owner = () => WindowContext | undefined
type Job = { interactive: boolean; abort: AbortController; applying: boolean; done: Promise<void> }
type Receipts = Record<string, StoreUpdateStatus>
const schedules = new WeakMap<Session, Schedule>()
const hour = 3600_000
const validID = (id: string) => /^[a-p]{32}$/.test(id)

export function watchStore(ses: Session, ctx: WindowContext, profile: string, owner: Owner) {
  const schedule = new Schedule(ses, ctx, profile, owner)
  schedules.set(ses, schedule)
  return schedule
}

export function storeUpdates(ses: Session) {
  const schedule = schedules.get(ses)
  if (!schedule) throw Error('This Profile does not support extension updates.')
  return schedule
}

// One schedule per persistent Profile. No extension is eligible until
// the user opts in on this Mac. Dormant Profiles never start a session
// for the sake of an update, and disabled extensions aren't loaded.
class Schedule {
  private timer?: NodeJS.Timeout
  private jobs = new Map<string, Job>()
  private key: string
  private receipts: Receipts
  constructor(
    private ses: Session,
    ctx: WindowContext,
    private profile: string,
    private owner: Owner,
  ) {
    this.key = 'store-updates-' + profile
    this.receipts = ctx.library.get<Receipts>(this.key, {})
  }

  private managed(id: string) {
    if (!validID(id)) return
    const item = this.ses.extensions.getExtension(id)
    return item && updateDirectory(this.ses, item) ? item : undefined
  }

  private save(ctx: WindowContext, id: string, value?: StoreUpdateStatus) {
    if (!validID(id) || !ctx.shared.data.profiles.some((p) => p.id === this.profile)) return
    const records = { ...this.receipts }
    if (value) records[id] = value
    else delete records[id]
    ctx.library.put(this.key, records)
    this.receipts = records
    broadcast(ctx.shared, 'extensionsChanged', this.profile)
  }

  status(id: string): StoreUpdateStatus {
    const item = this.receipts[id] ?? { automatic: false }
    return this.jobs.has(id) ? { ...item, state: 'checking' } : item
  }

  applying(id: string) {
    return !!this.jobs.get(id)?.applying
  }

  async stop(id: string) {
    const active = this.jobs.get(id)
    if (!active) return
    // Once the new directory is installed, let replacement or rollback
    // finish before disabling/removing either copy.
    if (!active.applying) active.abort.abort()
    await active.done.catch(() => {})
  }

  forget(ctx: WindowContext, id: string) {
    if (this.receipts[id]) this.save(ctx, id)
    this.schedule()
  }

  async automatic(ctx: WindowContext, id: string, enable: boolean) {
    if (!validID(id) || (enable && !this.managed(id))) throw Error('Choose an enabled store extension.')
    if (!enable && !this.jobs.get(id)?.interactive) await this.stop(id)
    const previous = this.receipts[id]
    if (!!previous?.automatic === enable) return
    this.save(ctx, id, enable ? { automatic: true } : { ...previous, automatic: false })
    this.schedule()
  }

  private due(id: string, now: number) {
    const item = this.receipts[id]
    if (!item?.automatic || this.jobs.has(id) || !this.managed(id)) return Infinity
    if (!item.checked || item.checked > now) return 0
    return Math.max(0, item.checked + (item.state === 'failed' ? hour : 6 * hour) - now)
  }

  schedule(minDelay = 0) {
    clearTimeout(this.timer)
    const now = Date.now()
    let wait = Infinity
    for (const id of Object.keys(this.receipts)) wait = Math.min(wait, this.due(id, now))
    if (Number.isFinite(wait)) {
      this.timer = setTimeout(() => void this.runDue(), Math.max(wait, minDelay))
      this.timer.unref()
    }
  }

  private async runDue() {
    // At most one background download at a time, even while several
    // extensions are opted in or several windows share the Profile.
    if (this.jobs.size) return this.schedule(30000)
    const ctx = this.owner()
    if (!ctx) return this.schedule(5 * 60_000)
    if (!ctx.shared.data.profiles.some((p) => p.id === this.profile)) return
    const id = Object.keys(this.receipts).find((id) => this.due(id, Date.now()) === 0)
    const ext = id && this.managed(id)
    if (!ext) return this.schedule()
    await this.check(ctx, ext, false).catch(() => {})
    this.schedule(1000)
  }

  async manual(ctx: WindowContext, id?: string) {
    const selected = id ? this.managed(id) : undefined
    if (id && !selected) throw Error('Choose an enabled store extension.')
    let failed = false
    for (const ext of selected ? [selected] : this.ses.extensions.getAllExtensions()) {
      if (ctx.window.isDestroyed()) break
      if (!updateDirectory(this.ses, ext)) continue
      try {
        await this.check(ctx, ext, true)
      } catch {
        failed = true
      }
    }
    this.schedule()
    if (failed) throw Error('Some extension updates could not be installed.')
  }

  private async check(ctx: WindowContext, ext: Extension, interactive: boolean): Promise<void> {
    const id = ext.id
    const prior = this.jobs.get(id)
    if (prior) {
      await prior.done
      // An automatic check cannot grant new access. A user who requested
      // a review while it was running can continue with a fresh package.
      if (
        interactive &&
        !prior.interactive &&
        this.receipts[id]?.state === 'review' &&
        this.managed(id)?.path === ext.path
      )
        await this.check(ctx, ext, true)
      return
    }
    const job: Job = {
      interactive,
      abort: new AbortController(),
      applying: false,
      done: Promise.resolve(),
    }
    const run = async () => {
      const save = (value: StoreUpdateStatus) => {
        if (!job.abort.signal.aborted) this.save(ctx, id, value)
      }
      try {
        const result = await updateStorePackage(
          ctx,
          this.ses,
          this.profile,
          ext,
          interactive,
          job.abort.signal,
          () => {
            job.applying = true
          },
        )
        if (result) save({ ...result, automatic: !!this.receipts[id]?.automatic, checked: Date.now() })
      } catch (error) {
        save({ automatic: !!this.receipts[id]?.automatic, state: 'failed', checked: Date.now() })
        if (!job.abort.signal.aborted) throw error
      } finally {
        this.jobs.delete(id)
        if (job.applying) {
          reconcileSearch(ctx, this.profile, this.ses)
          refreshExtensions(this.ses, this.profile)
        }
        broadcast(ctx.shared, 'extensionsChanged', this.profile)
      }
    }
    this.jobs.set(id, job)
    job.done = run()
    broadcast(ctx.shared, 'extensionsChanged', this.profile)
    return job.done
  }
}
