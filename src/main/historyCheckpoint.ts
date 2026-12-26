import { resolve } from 'node:path'
import { Worker } from 'node:worker_threads'
import type { DatabaseSync, StatementSync } from 'node:sqlite'

// SQLite normally checkpoints at 1,000 pages inside COMMIT. During a
// long import that disk sync can hold up the browser UI. Ask another
// connection to do it between batches before reaching the threshold.
// Built-in auto-checkpointing and durability settings stay untouched.
export class HistoryCheckpoint {
  private inspect?: StatementSync
  private worker?: Worker
  private idle?: NodeJS.Timeout
  private pending?: { promise: Promise<void>; resolve: () => void }
  private closed = false

  constructor(
    private db: DatabaseSync,
    private path: string,
  ) {}

  afterBatch() {
    if (this.closed) return
    if (this.pending) return this.pending.promise
    try {
      if (!this.inspect) {
        // Older versions treat an unrecognized mode as PASSIVE and
        // would do the checkpoint here. Stick to ordinary commits there.
        const [major, minor] = (process.versions.sqlite ?? '').split('.').map(Number)
        if (!(major > 3 || (major === 3 && minor >= 54))) return this.close()
        this.inspect = this.db.prepare('PRAGMA main.wal_checkpoint(NOOP)')
      }
      const row = this.inspect.get()
      if (!row || row.busy || Number(row.log) - Number(row.checkpointed) < 720) return
      clearTimeout(this.idle)
      if (!this.worker) {
        const base = typeof __dirname === 'string' ? __dirname : 'dist'
        const worker = new Worker(resolve(base, 'history-checkpoint.cjs'), {
          workerData: this.path,
          name: 'history-checkpoint',
        })
        this.worker = worker
        const failed = () => {
          if (worker === this.worker) this.close()
        }
        worker.once('error', failed)
        worker.once('exit', failed)
        worker.on('message', () => {
          if (worker !== this.worker) return
          this.pending?.resolve()
          this.pending = undefined
          worker.unref()
          this.idle = setTimeout(() => this.release(), 5000)
          this.idle.unref()
        })
      }
      this.worker.ref()
      let done!: () => void
      const promise = new Promise<void>((resolve) => {
        done = resolve
      })
      this.pending = { promise, resolve: done }
      this.worker.postMessage(true)
      return promise
    } catch {
      this.close()
    }
  }

  private release() {
    clearTimeout(this.idle)
    const worker = this.worker
    this.worker = undefined
    void worker?.terminate()
    this.pending?.resolve()
    this.pending = undefined
  }

  close() {
    this.closed = true
    this.release()
  }
}
