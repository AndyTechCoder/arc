import { availableSources } from '../shared/filterSources'
import { Worker } from 'node:worker_threads'
import { join } from 'node:path'

const maxBytes = 32 * 1024 * 1024
export async function downloadRules(
  id: string,
  load: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const source = availableSources.get(id)
  if (!source) throw Error('Unknown list')
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 75000)
  const files = new Array<string>(source.urls.length)
  let remaining = maxBytes
  let cursor = 0
  const read = async () => {
    while (cursor < source.urls.length) {
      const i = cursor++
      const response = await load(source.urls[i], {
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      })
      if (!response.ok || !response.body || response.headers.get('content-type')?.includes('text/html'))
        throw Error('List unavailable')
      if (Number(response.headers.get('content-length')) > remaining) throw Error('List too large')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let text = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        remaining -= value.length
        if (remaining < 0) throw Error('List too large')
        text += decoder.decode(value, { stream: true })
      }
      files[i] = text + decoder.decode()
    }
  }
  try {
    await Promise.all([read(), read(), read()])
    return files
  } finally {
    controller.abort()
    clearTimeout(timeout)
  }
}

export function compileOffThread(files: string[]) {
  return new Promise<Uint8Array>((resolve, reject) => {
    const worker = new Worker(join(__dirname, 'filter-worker.cjs'), {
      workerData: files,
      name: 'content-filter',
      resourceLimits: { maxOldGenerationSizeMb: 768 },
    })
    const timer = setTimeout(() => {
      void worker.terminate()
      reject(Error('List processing timed out'))
    }, 60000)
    worker.once('message', (bytes: Uint8Array) => {
      clearTimeout(timer)
      resolve(bytes)
    })
    worker.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    worker.once('exit', () => {
      clearTimeout(timer)
      reject(Error('List processing stopped'))
    })
  })
}
