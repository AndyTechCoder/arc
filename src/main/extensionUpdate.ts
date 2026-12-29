import { askSheet, cancelSheet } from './sheets'
import { uid } from '../shared/workspace'
import { packageIcon, packageTitle } from './arcSwitch/extensionNames'
import { app, type Extension, type Session } from 'electron'
import { basename, dirname, join } from 'node:path'
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import type { WindowContext } from './windows'
import { Worker } from 'node:worker_threads'
import type { unpackUpdate } from './verifyExtension'
import { storeRootFor } from './extensionPaths'
import { requestsNativeMessaging, reviewAccess } from '../shared/extensionCompatibility'
import { extensionLoaded } from './extensionLifecycle'
import { additionalAccess, extensionLabel } from './extensionAccess'

const endpoint = 'https://clients2.google.com/service/update2/crx'
const allowed = new Set(['clients2.google.com', 'clients2.googleusercontent.com', 'dl.google.com'])
const maxSize = 64 * 1024 ** 2

export function freshStorePackage(id: string) {
  if (!/^[a-p]{32}$/.test(id)) throw Error('Invalid Chrome Web Store ID.')
  return download({ id, version: '0.0.0.0' })
}

async function openPackage(bytes: Uint8Array, id: string, version: string, signal: AbortSignal) {
  signal.throwIfAborted()
  type Package = ReturnType<typeof unpackUpdate>
  return new Promise<Package>((resolve, reject) => {
    const job = new Worker(join(__dirname, 'extension-package.cjs'), {
      name: 'extension-package',
      workerData: { bytes, id, version },
      resourceLimits: { maxOldGenerationSizeMb: 256 },
      transferList: [bytes.buffer as ArrayBuffer],
    })
    let done = false
    const fail = () => finish(null)
    function finish(output: { update: Package } | null) {
      if (done) return
      done = true
      signal.removeEventListener('abort', fail)
      void job.terminate()
      if (output) resolve(output.update)
      else reject(Error('Could not verify this extension package.'))
    }
    signal.addEventListener('abort', fail, { once: true })
    job.once('message', finish)
    job.once('error', fail)
    job.once('exit', fail)
  })
}

async function download(ext: Pick<Extension, 'id' | 'version'>, stop?: AbortSignal) {
  let url = new URL(endpoint)
  url.searchParams.set('response', 'redirect')
  url.searchParams.set('acceptformat', 'crx3')
  url.searchParams.set('x', new URLSearchParams({ id: ext.id, v: ext.version, uc: '' }).toString())
  url.searchParams.set('prodversion', process.versions.chrome)
  const timeout = AbortSignal.timeout(30000)
  const signal = stop ? AbortSignal.any([stop, timeout]) : timeout
  for (let n = 0; n < 5; n++) {
    if (
      url.protocol !== 'https:' ||
      url.port ||
      url.username ||
      url.password ||
      !allowed.has(url.hostname)
    )
      throw Error('Unrecognized extension update server.')
    // The Profile's cookies, referrer and open tabs are not needed.
    const response = await fetch(url, { signal, redirect: 'manual', credentials: 'omit' })
    const location = response.headers.get('location')
    if (location && [301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      url = new URL(location, url)
      continue
    }
    if (response.status === 204) return
    if (response.status !== 200 || !response.body) throw Error('Unable to check for extension updates.')
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      if ((size += value.length) > maxSize) {
        await reader.cancel()
        throw Error('Extension update is larger than 64 MB.')
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    return openPackage(bytes, ext.id, ext.version, signal)
  }
  throw Error('Too many extension update redirects.')
}

// An update_url or a manifest key alone does not make a local folder
// eligible. Only operate on a version inside this Profile's store.
export function updateDirectory(ses: Session, ext: Extension) {
  const { path, id, version } = ext
  const root = storeRootFor(ses, path)
  if (!root || !/^[a-p]{32}$/.test(id) || !ext.manifest.key) return
  const directory = join(root, id)
  if (dirname(path) === directory && basename(path).split('_')[0] === version) return directory
  return
}

type Result = { state: 'current' | 'updated' | 'review'; version: string }
export async function updateStorePackage(
  ctx: WindowContext,
  ses: Session,
  profileId: string,
  ext: Extension,
  interactive: boolean,
  signal: AbortSignal,
  replacing: () => void,
): Promise<Result | undefined> {
  const { id, path, version } = ext
  const api = ses.extensions
  const directory = updateDirectory(ses, ext)
  if (!directory) return
  const current = () =>
    !signal.aborted && !ctx.window.isDestroyed() && api.getExtension(id)?.path === path
  if (!current()) return
  const next = await download(ext, signal)
  if (!current()) return
  if (!next) return { state: 'current', version }
  const added = additionalAccess(ext.manifest, next.manifest)
  if (added.length) {
    const review = { state: 'review', version: next.manifest.version } as const
    if (!interactive) return review
    const access = reviewAccess(added)
    if (!access) throw Error('Review this update on the Chrome Web Store.')
    const profileName = ctx.shared.data.profiles.find((p) => p.id === profileId)?.name
    if (!profileName || !ctx.window.isFocused()) return review
    const name = extensionLabel(ext.name) || id
    const title = packageTitle(next.manifest, next.files, app.getLocale())
    const requestId = uid()
    // Stopping the update or disabling the extension in a different
    // window must also release this window's pending review.
    const dismiss = () => cancelSheet(ctx, requestId)
    signal.addEventListener('abort', dismiss, { once: true })
    try {
      const result = await askSheet(ctx, {
        id: requestId,
        kind: 'extensionReview',
        action: 'update',
        extensionId: id,
        version: next.manifest.version,
        previousVersion: version,
        name,
        nextName: title && title !== name ? title : undefined,
        profile: extensionLabel(profileName),
        icon: packageIcon(next.manifest, next.files),
        nativeMessaging: requestsNativeMessaging(next.manifest),
        access,
      })
      if (!current()) return
      if (
        result !== 'accept' ||
        !ctx.window.isFocused() ||
        !ctx.shared.data.profiles.some((p) => p.id === profileId && p.name === profileName)
      )
        return review
    } finally {
      signal.removeEventListener('abort', dismiss)
    }
  }
  const storage = await realpath(ses.getStoragePath()!)
  if ((await realpath(directory)) !== join(storage, 'Web Store Extensions', id))
    throw Error('Invalid store directory.')
  const stage = await mkdtemp(join(storage, '.arc-update-'))
  const dest = join(directory, next.manifest.version + '_0')
  try {
    for (const [file, bytes] of Object.entries(next.files)) {
      signal.throwIfAborted()
      const name = join(stage, file)
      await mkdir(dirname(name), { recursive: true })
      await writeFile(name, bytes, { flag: 'wx', mode: 0o600 })
    }
    if (!current()) return
    await rename(stage, dest)
    if (!current()) {
      await rm(dest, { recursive: true, force: true })
      return
    }
    replacing()
    api.removeExtension(id)
    try {
      const installed = await api.loadExtension(dest)
      if (installed.id !== id || installed.version !== next.manifest.version) {
        api.removeExtension(installed.id)
        throw Error('Extension identity mismatch.')
      }
      extensionLoaded(ses, installed, 'update', version)
    } catch (error) {
      // A new manifest can require APIs that the installed engine lacks.
      // Roll back the failed version before the startup scanner can see it.
      await rm(dest, { recursive: true, force: true })
      await api.loadExtension(path)
      throw error
    }
    // The store loader picks the newest version on launch. Delete only
    // the previous managed package, never external extension files.
    await rm(path, { recursive: true, force: true }).catch(() => {})
    return { state: 'updated', version: next.manifest.version }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}
