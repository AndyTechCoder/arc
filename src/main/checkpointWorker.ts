import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'

// This connection only folds committed WAL pages into the destination
// database. It never sees a source browser folder, user SQL or row data.
const db = new DatabaseSync(workerData)
const flush = db.prepare('PRAGMA main.wal_checkpoint(PASSIVE)')
const port = parentPort!
port.on('message', () => {
  flush.get()
  port.postMessage(true)
})
port.on('close', () => db.close())
