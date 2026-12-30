import { Worker } from 'node:worker_threads'
import { join } from 'node:path'
import type { CommandPages } from '../shared/bridge'
import type {
  BookmarkUpdate,
  SearchReply,
  SearchQuery,
  SearchTask,
  APIQuery,
  APIResult,
  DeviceRequest,
} from './historySearch'
import type { TopSitesRequest, TopSitesAnswer } from './topSites'
import type { HistoryRequest, HistoryAnswer } from './extensionHistoryQuery'

type WindowJob = { api?: false; args: SearchQuery; finish: (entries: CommandPages) => void }
type APIJob = {
  api: true
  args: APIQuery
  finish: (entries: APIResult) => void
  unavailable: () => void
}

// A rare prefix can require scanning the entire profile. Keep it off the
// UI thread. Never allow an old keystroke to queue up behind another one
// from the same window. Two browser windows still get independent replies.
export class HistoryReader {
  private worker?: Worker
  private disabled = false
  private waiting = new Map<number, WindowJob>()
  private apiQueue: APIJob[] = []
  private current?: WindowJob | APIJob
  private id = 0

  constructor(
    private path: string,
    private local: (args: SearchQuery) => CommandPages,
  ) {}
  start() {
    if (!this.disabled && !this.worker) {
      try {
        const worker = new Worker(join(__dirname, 'history-worker.cjs'), {
          workerData: this.path,
          name: 'history-search',
        })
        this.worker = worker
        worker.on('message', (reply: SearchReply) => {
          if (worker !== this.worker || reply.id !== this.id || !this.current) return
          if (this.current.api && reply.api) this.current.finish(reply.entries)
          else if (!this.current.api && !reply.api) this.current.finish(reply.entries)
          else return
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
  bookmarks(update: BookmarkUpdate) {
    this.worker?.postMessage(update)
  }
  query(windowId: number, args: SearchQuery) {
    this.start()
    if (this.disabled) return this.local(args)
    return new Promise<CommandPages>((finish) => {
      this.waiting.get(windowId)?.finish({ history: [] })
      this.waiting.set(windowId, { args, finish })
      this.next()
    })
  }
  // Extension queries have independent promises. Bound their backlog and
  // service the user's Command Bar first between requests.
  extension(args: HistoryRequest): Promise<HistoryAnswer>
  extension(args: TopSitesRequest): Promise<TopSitesAnswer>
  extension(args: DeviceRequest): Promise<string | undefined>
  extension(args: APIQuery) {
    this.start()
    if (this.disabled || this.apiQueue.length >= 8) throw Error('History search is unavailable.')
    return new Promise<APIResult>((finish, reject) => {
      const unavailable = () => reject(Error('History search is unavailable.'))
      this.apiQueue.push({ api: true, args, finish, unavailable })
      this.next()
    })
  }
  private next() {
    if (this.current || !this.worker) return
    const entry = this.waiting.entries().next().value
    if (!entry) {
      const job = this.apiQueue.shift()
      if (!job) return
      this.current = job
      this.worker.postMessage({ id: ++this.id, api: true, args: job.args } satisfies SearchTask)
      return
    }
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
    for (const job of [this.current, ...this.waiting.values(), ...this.apiQueue.splice(0)]) {
      if (!job) continue
      if (job.api) {
        job.unavailable()
        continue
      }
      let entries: CommandPages = { history: [] }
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
