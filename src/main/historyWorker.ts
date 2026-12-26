import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { historyAnswer } from './extensionHistoryQuery'
import { topSites } from './topSites'
import { historySearch, type SearchTask, type SearchReply } from './historySearch'

// One read-only connection to the regular window library. Private
// libraries live only in memory, so they never start this worker.
const db = new DatabaseSync(workerData, { readOnly: true })
db.exec('PRAGMA busy_timeout=500')
db.function('history_lower', { deterministic: true }, (text) => String(text).toLowerCase())
parentPort!.on('message', ({ id, args, api }: SearchTask) => {
  if (api) {
    const entries = args.op === 'topSites' ? topSites(db, args.profile) : historyAnswer(db, args)
    parentPort!.postMessage({ id, api, entries } satisfies SearchReply)
    return
  }
  const entries = historySearch(db, args)
  parentPort!.postMessage({ id, entries } satisfies SearchReply)
})
