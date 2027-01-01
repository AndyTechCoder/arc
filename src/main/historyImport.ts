import { dialog } from 'electron'
import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { ID } from '../shared/types'
import type { HistoryImported, HistoryProgress, HistorySelection } from '../shared/historyImport'
import type { HistoryMessage } from './historyImportWorker'
import { broadcast, send, type WindowContext } from './windows'

const jobs = new Map<WindowContext, HistoryJob>()
const failed = 'Couldn’t read this History file. Choose another file and try again.'
const expired = 'This preview expired. Choose the History file again.'

function validProfile(ctx: WindowContext, id: ID) {
  return ctx.options.mode === 'browser' && ctx.store.data.profiles.some((p) => p.id === id)
}

class HistoryJob {
  private worker?: Worker
  private timer?: NodeJS.Timeout
  private selected?: (preview: HistorySelection) => void
  private finished?: (result: HistoryImported) => void
  private count?: number
  private links = 0
  private lastProgress = 0
  private progress: HistoryProgress
  profileId?: ID

  constructor(
    readonly ctx: WindowContext,
    readonly ticket: ID,
  ) {
    this.progress = { ticket, processed: 0, added: 0 }
    jobs.set(ctx, this)
    ctx.window.once('closed', this.cancel)
    ctx.window.webContents.once('render-process-gone', this.cancel)
  }

  private active() {
    return jobs.get(this.ctx) === this
  }

  private expire(ms: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.end(true, expired), ms)
    this.timer.unref()
  }

  async choose(): Promise<HistorySelection> {
    try {
      const { filePaths, canceled } = await dialog.showOpenDialog(this.ctx.window, {
        title: 'Import Browsing History',
        message: 'Choose the History file inside a closed Arc or Chromium Profile.',
        properties: ['openFile', 'showHiddenFiles'],
      })
      if (!this.active()) return null
      if (canceled || !filePaths[0]) {
        this.cancel()
        return null
      }
      const worker = new Worker(join(__dirname, 'history-import.cjs'), {
        workerData: filePaths[0],
        name: 'history-import',
        resourceLimits: { maxOldGenerationSizeMb: 512 },
      })
      this.worker = worker
      this.expire(120_000)
      worker.once('error', () => this.end(true, failed))
      worker.once('exit', () => this.end(true, failed))
      worker.on('message', this.receive)
      worker.unref()
      return new Promise((resolve) => {
        this.selected = resolve
      })
    } catch {
      this.cancel()
      return { error: failed }
    }
  }

  private receive = async (message: HistoryMessage) => {
    if (!this.active()) return
    if ('error' in message) return this.end(true, message.error)
    if ('preview' in message) {
      this.count = message.preview.visits
      this.links = message.preview.links ?? 0
      this.selected?.(message.preview)
      this.selected = undefined
      if (!this.count) return this.cancel()
      this.expire(10 * 60_000)
      return
    }
    const id = this.profileId
    if (!id || !validProfile(this.ctx, id) || !this.count) return this.end(true, failed)
    try {
      if ('rows' in message) {
        if (!message.rows.length || this.progress.processed + message.rows.length > this.count)
          return this.end(true, failed)
        this.progress.added += this.ctx.library.visits.merge(id, message.rows)
        this.progress.processed += message.rows.length
      } else {
        if (this.progress.processed !== this.count) return this.end(true, failed)
        const checked = this.progress.linksChecked ?? 0
        if ('done' in message) {
          if (checked !== this.links) return this.end(true, failed)
          return this.end(false, undefined, message.suggestedSites)
        }
        if (!message.referrals.length || checked + message.referrals.length > this.links)
          return this.end(true, failed)
        this.ctx.library.visits.mergeReferrals(id, message.referrals)
        this.progress.linksChecked = checked + message.referrals.length
      }
      // Announce the switch from visits to the links between them even
      // when the final batch arrived inside the normal throttle window.
      const lastVisit = 'rows' in message && this.progress.processed === this.count
      if (lastVisit || performance.now() - this.lastProgress > 100) {
        send(this.ctx, 'historyImportProgress', this.progress)
        this.lastProgress = performance.now()
        this.expire(120_000)
      }
      await this.ctx.library.afterHistoryBatch()
      // A worker can deliver another message in the same event-loop turn.
      // Yield between commits so input, window timers and Stop can run.
      setImmediate(() => {
        if (this.active()) this.worker!.postMessage('next')
      })
    } catch {
      this.end(true, 'Couldn’t save more visits. Check your available disk space.')
    }
  }

  start(profileId: ID) {
    if (!validProfile(this.ctx, profileId) || !this.count || this.profileId || !this.worker) return
    this.profileId = profileId
    this.expire(120_000)
    return new Promise<HistoryImported>((resolve) => {
      this.finished = resolve
      this.worker!.postMessage('next')
    })
  }

  cancel = () => this.end(true)

  private end(stopped: boolean, error?: string, suggestedSites?: string[]) {
    if (!this.active()) return
    jobs.delete(this.ctx)
    clearTimeout(this.timer)
    const win = this.ctx.window
    if (!win.isDestroyed()) {
      win.off('closed', this.cancel)
      if (!win.webContents.isDestroyed()) win.webContents.off('render-process-gone', this.cancel)
    }
    void this.worker?.terminate()
    this.selected?.(error ? { error } : null)
    this.finished?.({ ...this.progress, stopped, error, suggestedSites })
    if (this.profileId && this.progress.added) broadcast(this.ctx.store, 'visitRecorded', this.profileId)
  }
}

export function chooseHistory(ctx: WindowContext, ticket: ID) {
  if (ctx.options.mode !== 'browser' || typeof ticket !== 'string' || !/^[0-9a-f-]{36}$/i.test(ticket))
    return null
  jobs.get(ctx)?.cancel()
  return new HistoryJob(ctx, ticket).choose()
}

export function importHistory(ctx: WindowContext, { ticket, profileId }: { ticket: ID; profileId: ID }) {
  const job = jobs.get(ctx)
  if (job?.ticket === ticket) {
    const result = job.start(profileId)
    if (result) return result
  }
  return { ticket, processed: 0, added: 0, stopped: true, error: expired }
}

export function cancelHistoryImport(ctx: WindowContext, ticket: ID) {
  const job = jobs.get(ctx)
  if (job?.ticket === ticket) job.cancel()
}

// A clear or delete in a different window wins over an active import.
export function stopHistoryWrites(ctx: WindowContext, profileId: ID) {
  for (const job of jobs.values())
    if (job.ctx.library === ctx.library && job.profileId === profileId) job.cancel()
}
