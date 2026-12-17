import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { historySearch, type SearchTask, type SearchReply } from './historySearch'

// One read-only connection to the regular window library. Private
// libraries live only in memory, so they never start this worker.
const db = new DatabaseSync(workerData, { readOnly: true })
db.exec('PRAGMA busy_timeout=500')
parentPort!.on('message', ({ id, args }: SearchTask) => {
  const entries = historySearch(db, args)
  parentPort!.postMessage({ id, entries } satisfies SearchReply)
})
