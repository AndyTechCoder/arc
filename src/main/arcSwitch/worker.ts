import { parentPort, workerData } from 'node:worker_threads'
import type { SwitchChoice, SwitchProgress, SwitchPreview } from '../../shared/arcSwitch'
import type { ImportedVisit } from '../../shared/historyImport'
import { SwitchError } from './files'
import { readSource, type Location, type SourcePlan } from './source'
import { prepareSwitch, selectedSource, type StagedSwitch } from './prepare'

export type SwitchMessage =
  | { progress: Omit<SwitchProgress, 'ticket'> }
  | { preview: SwitchPreview }
  | { error: string }
  | { bundle: StagedSwitch }
  | { rows: ImportedVisit[]; profile: string }
  | { picture: string; bytes: Uint8Array }
  | { complete: true }

const port = parentPort!
const post = (message: SwitchMessage) => port.postMessage(message)
function fail(error: unknown) {
  post({
    error:
      error instanceof SwitchError
        ? error.message
        : 'Couldn’t read this copy of Arc. Check that the folder is complete and Arc is closed.',
  })
}
function* sequence(plan: SourcePlan, choice: SwitchChoice): Generator<SwitchMessage> {
  const profiles = selectedSource(plan, choice)
  const bundle = prepareSwitch(plan, choice)
  yield { bundle }
  if (choice.categories.includes('history')) {
    for (const p of profiles) {
      if (!p.history) continue
      let rows: ImportedVisit[] = [],
        chars = 0
      const icons = choice.categories.includes('icons') ? p.tables.icons : undefined
      for (const row of p.history.rows(icons)) {
        rows.push(row)
        chars += row.url.length + row.title.length + (row.favicon?.length ?? 0)
        if (rows.length >= 288 || chars >= 128 * 1024) {
          yield { rows, profile: p.id }
          rows = []
          chars = 0
        }
      }
      if (rows.length) yield { rows, profile: p.id }
    }
  }
  if (choice.categories.includes('media')) {
    const selected = new Set(choice.profiles)
    for (const item of plan.captures) {
      if (selected.has(item.data.profileId)) yield { picture: item.data.id, bytes: item.bytes }
    }
  }
  yield { complete: true }
}

// Keep the scan and the immutable preview in this isolated worker. A single
// batch can be in flight, even if an import runs for several minutes.
try {
  const plan = readSource(workerData as Location, (progress) => post({ progress }))
  let stream: Generator<SwitchMessage> | undefined
  port.on('message', (choice: SwitchChoice | 'next') => {
    try {
      if (choice !== 'next' && !stream) stream = sequence(plan, choice)
      const message = stream?.next()
      if (message && !message.done) post(message.value)
    } catch (error) {
      fail(error)
    }
  })
  post({ preview: plan.preview })
} catch (error) {
  fail(error)
}
