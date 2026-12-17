import { readCollection, type EaselInput } from '../../shared/easelArchive'

// Decode the archive away from the interactive browser and without Node
// access. Only validated document fields and selected pictures leave here.
self.onmessage = (event: MessageEvent<{ input: EaselInput; profile: string }>) => {
  try {
    const result = readCollection(event.data.input, event.data.profile)
    self.postMessage({ result }, { transfer: result.images.map((bytes) => bytes.buffer) })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'The Easel archive is unreadable.' })
  }
}
