import { app, net } from 'electron'
import { randomUUID } from 'node:crypto'
import { downloadFile, verifiedFile, type LanguageFile } from './translationFile'
import { join } from 'node:path'
import { lstat, mkdir, readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import type { WindowContext } from './windows'
import type { TranslationPack } from '../shared/languages'
import models from './translation-models.json'

const registry: Record<string, { version: string; files: LanguageFile[] }> = models
const directory = () => join(app.getPath('userData'), 'Translation Models')
const loading = new Map<string, Promise<Uint8Array>>()
let generation = new AbortController()

async function load(file: LanguageFile, incognito: boolean) {
  const epoch = generation
  const path = join(directory(), file.hash)
  try {
    const stat = await lstat(path)
    if (stat.isFile() && stat.size === file.size) {
      const data = await readFile(path)
      if (verifiedFile(data, file)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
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
  const data = await downloadFile(file, download, incognito ? undefined : epoch.signal)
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

function readAsset(file: LanguageFile, incognito: boolean) {
  const key = (incognito ? 'private:' : 'regular:') + file.hash
  let promise = loading.get(key)
  if (!promise) {
    promise = load(file, incognito).finally(() => {
      if (loading.get(key) === promise) loading.delete(key)
    })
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
  if (clear) {
    const active = generation
    generation = new AbortController()
    active.abort()
    const pending = []
    for (const [key, task] of loading) {
      if (!key.startsWith('regular:')) continue
      loading.delete(key)
      pending.push(task)
    }
    // A rename already submitted to the filesystem can finish after
    // abort. Include it in the removal pass before reporting the size.
    await Promise.allSettled(pending)
  }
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
