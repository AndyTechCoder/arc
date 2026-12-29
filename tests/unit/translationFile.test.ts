import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { setImmediate as turn } from 'node:timers/promises'
import { downloadFile } from '../../src/main/translationFile'

const contents = new TextEncoder().encode('Sample vocabulary data')
const file = {
  path: 'example/vocab.spm.gz',
  size: contents.length,
  hash: createHash('sha256').update(contents).digest('hex'),
}
const success = (data = contents) => new Response(new Uint8Array(gzipSync(data)))
const endpoint =
  'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/' + file.path

test('a language file survives a network handoff or a lost proxy connection', async () => {
  for (const error of [
    Error('net::ERR_NETWORK_CHANGED'),
    Error('net::ERR_INTERNET_DISCONNECTED'),
    new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }),
  ]) {
    let calls = 0
    const result = await downloadFile(file, async (url, init) => {
      assert.equal(url, endpoint)
      assert.equal(init.redirect, 'error')
      assert.equal(init.credentials, 'omit')
      assert.equal(init.cache, 'no-store')
      assert.equal(init.body, undefined)
      if (!calls++) throw error
      return success()
    })
    assert.deepEqual(result, contents)
    assert.equal(calls, 2)
  }
})

test('a stalled request before the headers or partway through the gzip stream can reconnect', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const headers of [false, true]) {
    let calls = 0,
      cancelled = false
    const task = downloadFile(file, async (_, init) => {
      if (++calls !== 1) return success()
      if (!headers)
        return new Promise<Response>((_, reject) => {
          init.signal!.addEventListener(
            'abort',
            () => {
              cancelled = true
              reject(init.signal!.reason)
            },
            { once: true },
          )
        })
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array([0x1f, 0x8b]))
          },
          cancel() {
            cancelled = true
          },
        }),
      )
    })
    await turn()
    t.mock.timers.tick(19_999)
    assert.equal(calls, 1)
    assert.equal(cancelled, false)
    t.mock.timers.tick(2)
    await turn()
    t.mock.timers.tick(301)
    assert.deepEqual(await task, contents)
    assert.equal(calls, 2)
    assert.equal(cancelled, true)
  }
})

test('only transient responses get a bounded retry and a cancelled download cannot restart', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let calls = 0
  const stop = new AbortController()
  const run = () =>
    downloadFile(
      file,
      async () => {
        calls++
        return new Response(null, { status: 503 })
      },
      stop.signal,
    )
  const finished = assert.rejects(run(), /503/)
  for (const wait of [300, 1200]) {
    await turn()
    t.mock.timers.tick(wait + 1)
  }
  await finished
  assert.equal(calls, 3)
  const next = assert.rejects(run(), { name: 'AbortError' })
  await turn()
  stop.abort()
  await next
  t.mock.timers.tick(200_000)
  assert.equal(calls, 4)
})

test('an invalid language file, a denied request or a TLS error ends the transfer immediately', async () => {
  for (const result of [
    () => new Response(null, { status: 403 }),
    () => new Response(null, { status: 503, headers: { 'retry-after': '90' } }),
    () => new Response(null, { status: 302, headers: { location: 'https://elsewhere.test/' } }),
    () => new Response('not gzipped'),
    () => success(new Uint8Array(file.size + 1)),
    () => success(new Uint8Array(file.size)),
    () => success(new Uint8Array(file.size - 1)),
    () => {
      throw Error('net::ERR_CERT_AUTHORITY_INVALID')
    },
    () => {
      throw Error('Offline')
    },
  ]) {
    let calls = 0
    await assert.rejects(
      downloadFile(file, async () => {
        calls++
        return result()
      }),
    )
    assert.equal(calls, 1)
  }
})
