import {
  buildNotice,
  day,
  recordLaunch,
  retention,
  selectBuild,
  summaryURL,
  type BuildLog,
} from '../shared/updates'
import type { Requests } from '../shared/bridge'
import { desktopRuns, installedBuild, checkForUpdates } from './updates'
import { windows, send, type WindowContext } from './windows'
import type { LibraryDB } from './storage'

// There is one daily check for the whole desktop. A private window neither
// schedules traffic nor turns an incomplete response into a cached result.
let log: BuildLog | undefined
let firstStartAfterUpdate = false
let pending: AbortController | undefined
let clock: NodeJS.Timeout | undefined
let retry = 0

function regular(ctx: WindowContext) {
  return (
    ctx.options.mode === 'browser' &&
    ctx.store === ctx.shared &&
    ctx.ready &&
    !ctx.window.isDestroyed() &&
    !ctx.window.webContents.isDestroyed()
  )
}

function save(db: LibraryDB) {
  try {
    db.put('desktop-builds', log)
  } catch {
    // A full disk should not strand a window during bootstrap.
  }
}

function history(db: LibraryDB) {
  if (!log) {
    try {
      const cached = db.get<BuildLog>('desktop-builds', {})
      if (cached && typeof cached === 'object' && !Array.isArray(cached)) log = cached
    } catch {}
    log ??= {}
    const old = log.installed
    firstStartAfterUpdate = recordLaunch(log, installedBuild)
    if (old !== log.installed) save(db)
  }
  return log
}

export function showLaunchShimmer(ctx: WindowContext) {
  if (ctx.store.data.settings.launchShimmer !== false) return true
  history(ctx.library)
  return firstStartAfterUpdate
}

export function noticeFor(ctx: WindowContext) {
  if (!regular(ctx)) return
  const data = history(ctx.library)
  const enabled = ctx.shared.data.settings.autoCheckUpdates === true
  return buildNotice(enabled ? data : { ...data, latest: undefined }, installedBuild)
}

async function refresh(db: LibraryDB, task: AbortController) {
  try {
    const latest = selectBuild(await desktopRuns(task.signal))
    if (task.signal.aborted) return
    Object.assign(history(db), { latest, lastCheck: Date.now() })
    retry = 0
    save(db)
  } catch {
    if (!task.signal.aborted) retry = Date.now() + 3600_000
  } finally {
    if (pending === task) {
      pending = undefined
      syncUpdateChecks()
    }
  }
}

export function syncUpdateChecks() {
  clearTimeout(clock)
  const targets = [...windows.values()].filter(regular)
  for (const ctx of targets) send(ctx, 'buildNotice', noticeFor(ctx))
  const ctx = targets[0]
  if (!ctx || ctx.shared.data.settings.autoCheckUpdates !== true) {
    pending?.abort()
    pending = undefined
    return
  }
  if (pending) return
  const { latest, lastCheck } = history(ctx.library)
  const now = Date.now()
  const last =
    typeof lastCheck === 'number' && Number.isFinite(lastCheck) && lastCheck <= now ? lastCheck : 0
  const next = Math.max(last + day, retry)
  if (next <= now) {
    pending = new AbortController()
    void refresh(ctx.library, pending)
    return
  }
  // An advertised artifact can expire between checks.
  const expires = latest && Number.isSafeInteger(latest.created) ? latest.created + retention : 0
  const at = expires > now ? Math.min(expires, next) : next
  clock = setTimeout(syncUpdateChecks, Math.max(100, at - now))
  clock.unref()
}

export function actOnBuild(ctx: WindowContext, input: Requests['buildAction'][0]) {
  const notice = noticeFor(ctx)
  if (!notice || notice.number !== input?.number || notice.kind !== input.kind) return syncUpdateChecks()
  const data = history(ctx.library)
  const open = (url: string) => send(ctx, 'link', { where: 'foreground', url })
  if (input.action === 'open') {
    if (notice.kind !== 'updated') return checkForUpdates(ctx.shared.data.settings.icon, open)
    const url = summaryURL(data, installedBuild)
    if (url) open(url)
  } else if (input.action !== 'dismiss') return
  if (notice.kind === 'updated') data.previous = undefined
  else data.dismissed = notice.number
  save(ctx.library)
  syncUpdateChecks()
}
