import { parentPort, workerData } from 'node:worker_threads'
import type { HistoryPreview, ImportedVisit, VisitReferral } from '../shared/historyImport'
import { importedSites } from './importedSites'
import { historyFailure, readHistorySource } from './historySource'

export type HistoryMessage =
  | { preview: HistoryPreview }
  | { rows: ImportedVisit[] }
  | { referrals: VisitReferral[] }
  | { done: true; suggestedSites: string[] }
  | { error: string }

const port = parentPort!
const post = (message: HistoryMessage) => port.postMessage(message)
try {
  const data = readHistorySource(workerData)
  const rows = data.rows()
  const sites = importedSites()
  const referrals = data.referrals()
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
    if (batch.length) return post({ rows: batch })
    const next = referrals.next()
    if (!next.done) return post({ referrals: next.value })
    post({ done: true, suggestedSites: sites.suggestions() })
  })
  post({ preview: data.preview })
} catch (error) {
  post({ error: historyFailure(error) })
}
