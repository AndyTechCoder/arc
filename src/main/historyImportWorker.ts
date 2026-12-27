import { parentPort, workerData } from 'node:worker_threads'
import type { HistoryPreview, ImportedVisit } from '../shared/historyImport'
import { importedSites } from './importedSites'
import { historyFailure, readHistorySource } from './historySource'

export type HistoryMessage =
  { preview: HistoryPreview } | { rows: ImportedVisit[]; suggestedSites?: string[] } | { error: string }

const port = parentPort!
const post = (message: HistoryMessage) => port.postMessage(message)
try {
  const data = readHistorySource(workerData)
  const rows = data.rows()
  const sites = importedSites()
  let remaining = data.preview.visits
  // The main process asks for another batch only after committing the
  // preceding one. Keep one batch in flight regardless of database size.
  port.on('message', () => {
    const batch: ImportedVisit[] = []
    let chars = 0
    while (batch.length < 96 && chars < 128 * 1024) {
      const next = rows.next()
      if (next.done) break
      batch.push(next.value)
      if (!next.value.failed) sites.add(next.value)
      chars += next.value.url.length + next.value.title.length
    }
    remaining -= batch.length
    post({ rows: batch, suggestedSites: remaining ? undefined : sites.suggestions() })
  })
  post({ preview: data.preview })
} catch (error) {
  post({ error: historyFailure(error) })
}
