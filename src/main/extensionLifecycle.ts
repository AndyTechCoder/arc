import { whenExtensionUnloads } from './extensionEvents'
import type { Extension, Session } from 'electron'
import {
  loadEvents,
  type LoadAction,
  type LoadVersion,
  type LoadEvents,
} from '../shared/extensionLifecycle'
import { managementChange } from './extensionManagement'
import type { WindowContext } from './windows'

type Controller = {
  loaded: (ext: Extension, action: LoadAction, previous?: string) => void
  forget: (id: string) => void
}

const sessions = new WeakMap<Session, Controller>()

export function extensionLoaded(ses: Session, ext: Extension, action: LoadAction, previous?: string) {
  sessions.get(ses)?.loaded(ext, action, previous)
}
export function extensionRemoved(ses: Session, id: string) {
  sessions.get(ses)?.forget(id)
}

// loadExtension may resolve while Chromium is still installing the
// manifest's worker. Allow one startup to finish before a developer can
// reload the same folder again. A broken worker must not block the UI.
export async function awaitExtensionActivation(ses: Session, ext: Extension) {
  if (ext.manifest.manifest_version !== 3 || !ext.manifest.background?.service_worker) return
  const scope = 'chrome-extension://' + ext.id + '/'
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, 900).unref()
  })
  async function ready() {
    for (const wait of [0, 25, 50, 100, 200, 400]) {
      if (wait) await new Promise<void>((resolve) => setTimeout(resolve, wait).unref())
      if (expired) break
      const now = ses.extensions.getExtension(ext.id)
      if (now?.path !== ext.path || now.version !== ext.version) break
      const worker = await ses.serviceWorkers.startWorkerForScope(scope).catch(() => undefined)
      if (worker && !worker.isDestroyed()) break
    }
  }
  try {
    await Promise.race([ready(), deadline])
  } finally {
    expired = true
    clearTimeout(timer)
  }
}

export function bindExtensionLifecycle(ses: Session, ctx: WindowContext, profileId: string) {
  const key = 'extension-versions-' + profileId
  const versions = ctx.library.get<Record<string, LoadVersion>>(key, {})
  const active = new Map<string, object>()
  // Version bookkeeping is independent of loading and validating a
  // package. An unavailable index must never cause a successful update
  // to be treated as a failed load and rolled back underneath its worker.
  function remember() {
    try {
      ctx.library.put(key, versions)
    } catch {
      console.warn('Could not save extension versions for this Profile.')
    }
  }
  const exists = () => ctx.shared.data.profiles.some((p) => p.id === profileId)
  const forget = (id: string) => {
    active.delete(id)
    if (!Object.hasOwn(versions, id)) return
    delete versions[id]
    if (exists()) remember()
  }
  whenExtensionUnloads(ses, (ext) => active.delete(ext.id))

  async function notify(ext: Extension, events: LoadEvents, token: object) {
    const { id, path, version } = ext
    const scope = 'chrome-extension://' + id + '/'
    const live = () => {
      if (active.get(id) !== token || !exists()) return false
      const now = ses.extensions.getExtension(id)
      return now?.path === path && now.version === version
    }
    // loadExtension can resolve before Chromium registers a new worker.
    // Wait for that one scope. Never retry a message after sending it.
    for (const wait of [0, 30, 80, 150, 300, 600, 1200, 2400]) {
      if (wait) await new Promise<void>((resolve) => setTimeout(resolve, wait).unref())
      if (!live()) return
      const worker = await ses.serviceWorkers.startWorkerForScope(scope).catch(() => undefined)
      if (!worker || worker.isDestroyed()) continue
      if (!live() || worker.scope !== scope || !worker.scriptURL.startsWith(scope)) return
      worker.send('arc:extension-loaded', id, version, events)
      return
    }
  }

  sessions.set(ses, {
    forget,
    loaded(ext, action, previous) {
      if (!exists() || !/^[a-p]{32}$/.test(ext.id)) return
      if (active.has(ext.id)) return
      const token = {}
      active.set(ext.id, token)
      const now = { version: ext.version, chromium: process.versions.chrome }
      const saved = versions[ext.id]
      const events = loadEvents(action, now, previous ? { ...now, version: previous } : saved)
      if (saved?.version !== now.version || saved.chromium !== now.chromium) {
        versions[ext.id] = now
        remember()
      }
      // A switched package kept off was already listed at installation.
      // Its own worker gets onInstalled only on its first activation.
      if ((action === 'install' && !previous) || action === 'update')
        managementChange(ses, 'onInstalled', ext.id)
      const manifest = ext.manifest
      if (manifest.manifest_version !== 3 || !manifest.background?.service_worker) return
      if (events.startup || events.installed)
        void notify(ext, events, token).catch(() => {
          // The worker can go away while an extension or its Profile closes.
        })
    },
  })
}
