import { app, net } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import type { WindowContext } from './windows'
import type { TranslationPack } from '../shared/languages'
import models from './translation-models.json'

type Asset = { hash: string; size: number; path: string }
const registry: Record<string, { version: string; files: Asset[] }> = models
const directory = () => join(app.getPath('userData'), 'Translation Models')
const valid = (data: Uint8Array, file: Asset) =>
  data.length === file.size && createHash('sha256').update(data).digest('hex') === file.hash
const loading = new Map<string, Promise<Uint8Array>>()
let generation = 0

async function load(file: Asset, incognito: boolean) {
  const epoch = generation
  const path = join(directory(), file.hash)
  try {
    const stat = await lstat(path)
    if (stat.isFile() && stat.size === file.size) {
      const data = await readFile(path)
      if (valid(data, file)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    }
  } catch {
    /* Missing or stale models can be fetched again. */
  }
  // The request contains only a pinned filename. No input text, site URL
  // or Profile cookies enter this process from the translation worker.
  // Honor Node's explicit proxy opt-in for managed desktops. Otherwise
  // Chromium uses the operating system network settings. Both verify TLS.
  const download =
    process.env.NODE_USE_ENV_PROXY === '1' && process.env.HTTPS_PROXY
      ? globalThis.fetch
      : net.fetch.bind(net)
  const response = await download(
    'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/' + file.path,
    {
      signal: AbortSignal.timeout(120_000),
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
    },
  )
  if (!response.ok || !response.body) throw Error('Model download failed (' + response.status + ').')
  const data = new Uint8Array(file.size)
  // Registry objects are gzip archives. Bound the decoded stream by the
  // exact uncompressed length in Mozilla's signed catalog before caching.
  const reader = response.body.pipeThrough(new DecompressionStream('gzip')).getReader()
  let index = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (index + value.length > data.length) throw Error('Model file too large.')
      data.set(value, index)
      index += value.length
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  if (index !== file.size || !valid(data, file)) throw Error('Invalid language model.')
  if (!incognito && generation === epoch) {
    const temp = path + '.' + randomUUID()
    try {
      await mkdir(directory(), { recursive: true, mode: 0o700 })
      await writeFile(temp, data, { flag: 'wx', mode: 0o600 })
      if (generation === epoch) await rename(temp, path)
      else await unlink(temp)
    } catch {
      await unlink(temp).catch(() => {})
    }
  }
  return data
}

function readAsset(file: Asset, incognito: boolean) {
  const key = (incognito ? 'private:' : 'regular:') + file.hash
  let promise = loading.get(key)
  if (!promise) {
    promise = load(file, incognito).finally(() => loading.delete(key))
    loading.set(key, promise)
  }
  return promise
}

export async function translationPack(
  ctx: WindowContext,
  { from, to }: { from: string; to: string },
): Promise<TranslationPack> {
  const key = from + '>' + to
  if (!Object.hasOwn(registry, key)) throw Error('This language pair is unavailable.')
  const [model, shortlist, ...vocabs] = await Promise.all(
    registry[key].files.map((f) => readAsset(f, ctx.options.mode === 'incognito')),
  )
  return { model, shortlist, vocabs }
}

export async function translationStorage(ctx: WindowContext, { clear }: { clear?: boolean }) {
  // Both the native preferences window and the regular More Settings tab
  // manage this device cache. Private and temporary windows never list it.
  if (ctx.options.mode !== 'settings' && ctx.options.mode !== 'browser')
    throw Error('Open Language Settings in a regular window to manage translation files.')
  if (clear) generation++
  const files = await readdir(directory()).catch(() => [] as string[])
  let size = 0
  for (const name of files) {
    if (!/^[a-f0-9]{64}$/.test(name)) continue
    const path = join(directory(), name)
    const stat = await lstat(path).catch(() => null)
    if (
      stat?.isFile() &&
      (!clear ||
        !(await unlink(path).then(
          () => true,
          () => false,
        )))
    )
      size += stat.size
  }
  return size
}
