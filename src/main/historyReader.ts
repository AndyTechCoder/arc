import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { HistoryEntry } from '../shared/types'
import type { SearchReply, SearchQuery, SearchTask } from './historySearch'

type Job = { args: SearchQuery; finish: (entries: HistoryEntry[]) => void }

// A rare prefix can require scanning the entire profile. Keep it off the
// UI thread. Never allow an old keystroke to queue up behind another one
// from the same window. Two browser windows still get independent replies.
export class HistoryReader {
  private worker?: Worker
  private disabled = false
  private waiting = new Map<number, Job>()
  private current?: Job
  private id = 0

  constructor(
    private path: string,
    private local: (args: SearchQuery) => HistoryEntry[],
  ) {}
  start() {
    if (!this.disabled && !this.worker) {
      try {
        const worker = new Worker(join(__dirname, 'history-worker.cjs'), {
          workerData: this.path,
          name: 'history-search',
        })
        this.worker = worker
        worker.on('message', ({ id, entries }: SearchReply) => {
          if (id !== this.id || !this.current) return
          this.current.finish(entries)
          this.current = undefined
          this.next()
        })
        const failed = () => {
          if (this.worker !== worker) return
          console.warn('The history reader stopped. Using the main connection.')
          this.disable(true)
        }
        worker.on('error', failed)
        worker.once('exit', failed)
        worker.unref()
      } catch {
        this.disabled = true
      }
    }
  }
  query(windowId: number, args: SearchQuery) {
    this.start()
    if (this.disabled) return this.local(args)
    return new Promise<HistoryEntry[]>((finish) => {
      this.waiting.get(windowId)?.finish([])
      this.waiting.set(windowId, { args, finish })
      this.next()
    })
  }
  private next() {
    if (this.current || !this.worker) return
    const entry = this.waiting.entries().next().value
    if (!entry) return
    const [windowId, job] = entry
    this.waiting.delete(windowId)
    this.current = job
    this.worker.postMessage({ id: ++this.id, args: job.args } satisfies SearchTask)
  }
  private disable(retry: boolean) {
    this.disabled = true
    const worker = this.worker
    this.worker = undefined
    void worker?.terminate()
    for (const job of [this.current, ...this.waiting.values()]) {
      if (!job) continue
      let entries: HistoryEntry[] = []
      if (retry) {
        try {
          entries = this.local(job.args)
        } catch {
          /* The library might be closing. */
        }
      }
      job.finish(entries)
    }
    this.waiting.clear()
    this.current = undefined
  }
  close() {
    this.disable(false)
  }
}
