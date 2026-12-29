import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

export type LanguageFile = { hash: string; size: number; path: string }
type Download = (url: string, init: RequestInit) => Promise<Response>
const origin = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/'
const retryAfter = [300, 1200]

export function verifiedFile(data: Uint8Array, file: LanguageFile) {
  return data.length === file.size && createHash('sha256').update(data).digest('hex') === file.hash
}

// Chromium may briefly report a disconnected network during a handoff
// before reporting a route change. Both share the same bounded retries.
// With an explicit environment proxy Node puts the code on the cause.
// Never retry a certificate, policy, redirect or model validation failure.
class TemporaryFailure extends Error {}
function interrupted(error: unknown) {
  if (error instanceof TemporaryFailure) return true
  if (!(error instanceof Error)) return false
  if (
    /^net::ERR_(?:NETWORK_CHANGED|INTERNET_DISCONNECTED|CONNECTION_(?:RESET|CLOSED|ABORTED|TIMED_OUT)|TIMED_OUT|HTTP2_PING_FAILED|QUIC_NETWORK_IDLE_TIMEOUT)$/.test(
      error.message,
    )
  )
    return true
  const cause = error.cause
  return (
    !!cause &&
    typeof cause === 'object' &&
    'code' in cause &&
    typeof cause.code === 'string' &&
    /^(?:ECONNRESET|ETIMEDOUT|EPIPE|EAI_AGAIN|UND_ERR_(?:CONNECT_TIMEOUT|HEADERS_TIMEOUT|BODY_TIMEOUT|SOCKET))$/.test(
      cause.code,
    )
  )
}

async function unpack(
  response: Response,
  file: LanguageFile,
  signal: AbortSignal,
  progress: () => void,
) {
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {})
    const temporary =
      [408, 500, 502, 503, 504].includes(response.status) && !response.headers.has('retry-after')
    const Failure = temporary ? TemporaryFailure : Error
    throw new Failure('Model download failed (' + response.status + ').')
  }
  // Start with a new buffer on every attempt. Never append data from a
  // second connection to an incomplete or unverified gzip stream.
  const data = new Uint8Array(file.size)
  const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader()
  const cancel = () => {
    void reader.cancel().catch(() => {})
  }
  signal.addEventListener('abort', cancel, { once: true })
  let index = 0
  try {
    signal.throwIfAborted()
    while (true) {
      const { done, value } = await reader.read()
      signal.throwIfAborted()
      if (done) break
      if (index + value.length > data.length) throw Error('Model file too large.')
      data.set(value, index)
      index += value.length
      if (value.length) progress()
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    await reader.cancel().catch(() => {})
  }
  if (index !== file.size || !verifiedFile(data, file)) throw Error('Invalid language model.')
  return data
}

export async function downloadFile(file: LanguageFile, download: Download, stop?: AbortSignal) {
  const deadline = AbortSignal.timeout(120_000)
  const budget = stop ? AbortSignal.any([deadline, stop]) : deadline
  for (let turn = 0; ; turn++) {
    budget.throwIfAborted()
    // Leave time for a second connection if the first goes silent. A
    // progressing transfer can use the entire original two-minute budget.
    const idle = new AbortController()
    const signal = AbortSignal.any([budget, idle.signal])
    const timer = setTimeout(() => idle.abort(), turn < retryAfter.length ? 20_000 : 120_000)
    try {
      const response = await download(origin + file.path, {
        signal,
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
      })
      timer.refresh()
      return await unpack(response, file, signal, () => timer.refresh())
    } catch (error) {
      budget.throwIfAborted()
      if (turn >= retryAfter.length || (!idle.signal.aborted && !interrupted(error))) throw error
    } finally {
      clearTimeout(timer)
    }
    await wait(retryAfter[turn], undefined, { signal: budget })
  }
}
