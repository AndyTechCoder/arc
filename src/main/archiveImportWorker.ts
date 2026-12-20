import { parentPort, workerData } from 'node:worker_threads'
import { readArchivedTabs } from './arcArchive'

try {
  parentPort!.postMessage(readArchivedTabs(Buffer.from(workerData as Uint8Array).toString('utf8')))
} catch {
  // Do not echo the parser's excerpt of potentially private page data.
  parentPort!.postMessage(null)
}
