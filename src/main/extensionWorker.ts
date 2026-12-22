import { parentPort, workerData } from 'node:worker_threads'
import { unpackUpdate } from './verifyExtension'

// A package can contain thousands of files. Validate the publisher,
// inspect the manifest and expand the archive off the browser event loop.
const { bytes, id, version } = workerData as { bytes: Uint8Array; id: string; version: string }
try {
  const update = unpackUpdate(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), id, version)
  if (update) {
    for (const [name, data] of Object.entries(update.files)) {
      // Avoid transferring the pooled buffer behind a small manifest.
      if (Buffer.isBuffer(data) || data.byteLength !== data.buffer.byteLength)
        update.files[name] = Uint8Array.from(data)
    }
  }
  const transfer = update
    ? [...new Set(Object.values(update.files).map((v) => v.buffer as ArrayBuffer))]
    : []
  parentPort?.postMessage({ update }, transfer)
} catch {
  parentPort?.postMessage(null)
}
