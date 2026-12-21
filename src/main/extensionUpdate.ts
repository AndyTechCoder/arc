import { dialog, type Extension, type Session } from 'electron'
import { basename, dirname, join } from 'node:path'
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises'
import type { WindowContext } from './windows'
import { unpackUpdate } from './verifyExtension'
import { storeRootFor } from './extensionPaths'
import { manifestAccess } from './extensionIndex'

const endpoint = 'https://clients2.google.com/service/update2/crx'
const allowed = new Set(['clients2.google.com', 'clients2.googleusercontent.com', 'dl.google.com'])
const maxSize = 64 * 1024 ** 2

export function freshStorePackage(id: string) {
  if (!/^[a-p]{32}$/.test(id)) throw Error('Invalid Chrome Web Store ID.')
  return download({ id, version: '0.0.0.0' })
}

async function download(ext: Pick<Extension, 'id' | 'version'>) {
  let url = new URL(endpoint)
  url.searchParams.set('response', 'redirect')
  url.searchParams.set('acceptformat', 'crx3')
  url.searchParams.set('x', new URLSearchParams({ id: ext.id, v: ext.version, uc: '' }).toString())
  url.searchParams.set('prodversion', process.versions.chrome)
  const signal = AbortSignal.timeout(30000)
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
    return unpackUpdate(Buffer.concat(chunks), ext.id, ext.version)
  }
  throw Error('Too many extension update redirects.')
}

function requested(manifest: Extension['manifest']) {
  const { permissions, hosts } = manifestAccess(manifest)
  return [...permissions, ...hosts]
}

async function update(ctx: WindowContext, ses: Session, ext: Extension) {
  const { id, path, version } = ext
  const api = ses.extensions
  const root = storeRootFor(ses, path)
  if (!root) return
  const directory = join(root, id)
  // Never update a developer folder, even if its manifest includes a key
  // and an update_url. Only touch a package inside this Profile's store.
  if (
    !/^[a-p]{32}$/.test(id) ||
    dirname(path) !== directory ||
    basename(path).split('_')[0] !== version ||
    !ext.manifest.key
  )
    return
  const current = () => !ctx.window.isDestroyed() && api.getExtension(id)?.path === path
  const next = await download(ext)
  if (!next || !current()) return
  const previous = new Set(requested(ext.manifest))
  const added = requested(next.manifest).filter((p) => !previous.has(p))
  if (added.length) {
    const detail = added
      .map((v) => v.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/gu, ' '))
      .join('\n')
    if (detail.length > 3500) throw Error('Review this update on the Chrome Web Store.')
    const { response } = await dialog.showMessageBox(ctx.window, {
      type: 'warning',
      buttons: ['Cancel', 'Update Extension'],
      cancelId: 0,
      defaultId: 0,
      message: 'Allow additional access for “' + ext.name + '”?',
      detail,
    })
    if (response !== 1 || !current()) return
  }
  const storage = await realpath(ses.getStoragePath()!)
  if ((await realpath(directory)) !== join(storage, 'Web Store Extensions', id))
    throw Error('Invalid store directory.')
  const stage = await mkdtemp(join(storage, '.arc-update-'))
  const dest = join(directory, next.manifest.version + '_0')
  try {
    for (const [file, bytes] of Object.entries(next.files)) {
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
    api.removeExtension(id)
    try {
      const installed = await api.loadExtension(dest)
      if (installed.id !== id || installed.version !== next.manifest.version) {
        api.removeExtension(installed.id)
        throw Error('Extension identity mismatch.')
      }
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
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

const checking = new WeakMap<Session, Promise<void>>()
export function updateStore(ctx: WindowContext, ses: Session) {
  const checkingNow = checking.get(ses)
  if (checkingNow) return checkingNow
  const run = async () => {
    let failed = false
    for (const ext of ses.extensions.getAllExtensions()) {
      if (ctx.window.isDestroyed()) break
      try {
        await update(ctx, ses, ext)
      } catch {
        failed = true
      }
    }
    if (failed) throw Error('Some extension updates could not be installed.')
  }
  const task = run().finally(() => checking.delete(ses))
  checking.set(ses, task)
  return task
}
