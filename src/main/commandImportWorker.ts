import { parentPort, workerData } from 'node:worker_threads'
import { readCommandChoices } from './commandChoices'

try {
  const plan = readCommandChoices(Buffer.from(workerData as Uint8Array).toString('utf8'))
  parentPort!.postMessage(plan)
} catch {
  // A JSON parser error may quote part of the file, including search text.
  parentPort!.postMessage(null)
}
