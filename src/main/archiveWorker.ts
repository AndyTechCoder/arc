import { parentPort, workerData } from 'node:worker_threads'
import { archiveParts, type ArchivePart } from './archiveMime'
import { prepareArchive } from './archiveMarkup'

const { input, root } = workerData as { input: Uint8Array | ArchivePart[]; root: string }
try {
  const parts = Array.isArray(input) ? input : archiveParts(input)
  const result = prepareArchive(parts, root)
  const transfer = result.flatMap((asset) => (asset ? [asset.data.buffer as ArrayBuffer] : []))
  parentPort?.postMessage(result, transfer)
} catch {
  parentPort?.postMessage(null)
}
