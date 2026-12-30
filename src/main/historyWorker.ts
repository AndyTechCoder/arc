import { DatabaseSync } from 'node:sqlite'
import { parentPort, workerData } from 'node:worker_threads'
import { historyAnswer } from './extensionHistoryQuery'
import { topSites } from './topSites'
import { BookmarkIndex } from './commandBookmarks'
import {
  visitedDevice,
  searchPages,
  type SearchTask,
  type SearchReply,
  type BookmarkUpdate,
} from './historySearch'

// One read-only connection to the regular window library. Private
// libraries live only in memory, so they never start this worker.
const db = new DatabaseSync(workerData, { readOnly: true })
db.exec('PRAGMA busy_timeout=500')
db.function('history_lower', { deterministic: true }, (text) => String(text).toLowerCase())
const index = new BookmarkIndex(db)
parentPort!.on('message', (message: SearchTask | BookmarkUpdate) => {
  if ('profile' in message) {
    if (message.warm) index.read(message.profile)
    else index.update(message.profile, message.used)
    return
  }
  const { id, args, api } = message
  if (api) {
    const entries =
      args.op === 'device'
        ? visitedDevice(db, args)
        : args.op === 'topSites'
          ? topSites(db, args.profile)
          : historyAnswer(db, args)
    parentPort!.postMessage({ id, api, entries } satisfies SearchReply)
    return
  }
  const entries = searchPages(db, args, index)
  parentPort!.postMessage({ id, entries } satisfies SearchReply)
})
