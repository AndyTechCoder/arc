import { app, webContents, type WebContents } from 'electron'
import { lastActive } from '../shared/tabTimes'
import {
  autoPause,
  monitorCPU,
  recordNotice,
  type PerformanceNotice,
  sampleBackground,
  sampleInterval,
  sustainedCPU,
  type CPUHistory,
} from '../shared/backgroundCPU'
import { keepAlive } from '../shared/pageRetention'
import { webURL } from '../shared/urls'
import { launches, guestPreferences } from './guestInfo'
import {
  fromGuest,
  send,
  type WindowContext,
  windows,
  whenDestroyed,
  whenMoved,
  whenMainNavigation,
} from './windows'
import { rendererProcesses } from './renderers'
import { downloading } from './downloads'

interface Activity {
  pageId: string
  edited: () => boolean
  history?: CPUHistory
  frozen?: Promise<boolean>
  paused?: boolean
  manual?: boolean
  offeredAt?: number
  resuming?: Promise<void>
}

const pages = new WeakMap<WebContents, Activity>()
export const backgroundFrozen = (guest: WebContents) => !!pages.get(guest)?.paused

// Only publish confirmed freezes. A requested transition can fail, or
// the tab can return to the foreground before Chromium acknowledges it.
function publish(guest: WebContents, page: Activity, paused: boolean) {
  if (guest.isDestroyed() || pages.get(guest) !== page || !!page.paused === paused) return
  page.paused = paused
  guest.emit('tab-updated')
}
const hidden = new Set<WebContents>()
let timer: NodeJS.Timeout | undefined

// Freeze a single Chromium document. Don't terminate a renderer, execute
// script in the page or hold a debugging connection between operations.
async function lifecycle(guest: WebContents, state: 'frozen' | 'active') {
  if (guest.isDestroyed() || guest.isCrashed()) return false
  const debuggerClient = guest.debugger
  let attached = false
  try {
    if (debuggerClient.isAttached() || (state === 'frozen' && guest.isDevToolsOpened())) return false
    debuggerClient.attach()
    attached = true
    await debuggerClient.sendCommand('Page.setWebLifecycleState', { state })
    return true
  } catch {
    return false
  } finally {
    if (attached && !guest.isDestroyed()) {
      try {
        if (debuggerClient.isAttached()) debuggerClient.detach()
      } catch {
        // A target can disappear between a command and detach.
      }
    }
  }
}

export function resumeBackgroundPage(guest: WebContents) {
  const page = pages.get(guest)
  if (!page) return
  page.history = undefined
  page.offeredAt = undefined
  if (!page.frozen) return page.resuming
  const frozen = page.frozen
  page.frozen = undefined
  // Chromium resumes on show. Also resume a hidden tab before checking
  // beforeunload, transferring it, or turning off Memory Saver.
  page.resuming = frozen
    .then(async (ok) => {
      if (ok) await lifecycle(guest, 'active')
      publish(guest, page, false)
    })
    .finally(() => {
      page.resuming = undefined
    })
  return page.resuming
}

function clear(guest: WebContents) {
  hidden.delete(guest)
  if (!hidden.size) {
    clearInterval(timer)
    timer = undefined
  }
}

export function trackBackgroundPage(guest: WebContents, pageId: string, edited: () => boolean) {
  pages.set(guest, { pageId, edited })
  whenDestroyed(guest, () => {
    pages.delete(guest)
    clear(guest)
  })
  whenMoved(guest, () => backgroundVisibility(guest, false))
  whenMainNavigation(guest, () => {
    void resumeBackgroundPage(guest)
  })
  guest.on('devtools-opened', () => {
    void resumeBackgroundPage(guest)
  })
  guest.on('render-process-gone', () => {
    void resumeBackgroundPage(guest)
  })
}

export function backgroundVisibility(guest: WebContents, background: boolean) {
  if (!pages.has(guest)) return
  if (!background) {
    clear(guest)
    void resumeBackgroundPage(guest)
    return
  }
  const page = pages.get(guest)!
  const settings = fromGuest(guest)?.store.data.settings
  if (page.frozen && !page.manual && settings && !autoPause(settings)) void resumeBackgroundPage(guest)
  hidden.add(guest)
  timer ??= setInterval(sample, sampleInterval).unref()
}

function protectedPages() {
  const ids = new Set<string>()
  for (const ctx of windows.values()) {
    for (const id of ctx.state.protectedIds) {
      const tab = ctx.store.data.items[id]
      if (tab?.kind === 'tab') for (const page of tab.pages) ids.add(page.id)
    }
  }
  return ids
}

// The list in Performance contains only loaded, ordinary web pages belonging
// to this Profile. Do not enumerate private windows, unreopened imports,
// extension views, local documents or the contents of another workspace.
export function activeSiteChoices(ctx: WindowContext, { profileId }: { profileId: string }) {
  if (ctx.options.mode !== 'browser' || !ctx.store.data.profiles.some((p) => p.id === profileId))
    return []
  const visits = new Map<string, number>()
  for (const item of Object.values(ctx.store.data.items)) {
    if (item.kind === 'tab' && !item.sleeping)
      for (const page of item.pages) visits.set(page.id, lastActive(ctx.store.data, item))
  }
  const sites = new Map<string, number>()
  for (const id of guestPreferences.keys()) {
    const guest = webContents.fromId(id)
    if (!guest || guest.isDestroyed() || guest.isCrashed()) continue
    const owner = fromGuest(guest)
    const source = launches.get(guest)
    if (
      owner?.store !== ctx.store ||
      owner.options.mode !== 'browser' ||
      source?.profileId !== profileId ||
      !visits.has(source.pageId)
    )
      continue
    const host = webURL(guest.getURL())?.hostname
    if (!host) continue
    sites.set(host, Math.max(sites.get(host) ?? 0, visits.get(source.pageId) ?? 0))
  }
  return [...sites].sort((a, b) => b[1] - a[1]).map(([host]) => host)
}

function excepted(ctx: WindowContext, guest: WebContents, url: string) {
  const profileId = launches.get(guest)?.profileId
  return keepAlive(url, ctx.store.data.profiles.find((p) => p.id === profileId)?.activeSites)
}

export function refreshActiveSites(ctx: WindowContext) {
  // Don't leave a process frozen for another sampler interval after a
  // new exception was added in this or another regular window.
  for (const guest of hidden) {
    if (guest.isDestroyed() || fromGuest(guest)?.store !== ctx.store) continue
    if (excepted(ctx, guest, guest.getURL())) void resumeBackgroundPage(guest)
  }
}

function eligible(guest: WebContents, page: Activity, protect: Set<string>) {
  const ctx = fromGuest(guest)
  if (
    !ctx?.ready ||
    ctx.options.mode !== 'browser' ||
    !monitorCPU(ctx.store.data.settings) ||
    protect.has(page.pageId) ||
    page.edited()
  )
    return false
  if (
    guest.isCrashed() ||
    guest.isLoading() ||
    // Embedded webviews report the focus of the whole BrowserWindow.
    // In that mode the shell's per-pane visibility is authoritative.
    (guest.getType() !== 'webview' && guest.isFocused()) ||
    guest.isDevToolsOpened() ||
    guest.isBeingCaptured() ||
    guest.isCurrentlyAudible() ||
    downloading(guest)
  )
    return false
  const url = guest.getURL()
  return !!webURL(url) && !excepted(ctx, guest, url)
}

function soleOwner(guest: WebContents, pid: number, owners: ReturnType<typeof rendererProcesses>) {
  const group = owners.pages.get(pid)
  return owners.complete && owners.sole.get(pid) === guest && group?.length === 1 && group[0] === guest
}

function pause(guest: WebContents, page: Activity, manual = false) {
  page.history = undefined
  page.offeredAt = undefined
  const pending = lifecycle(guest, 'frozen')
  page.frozen = pending
  page.manual = manual
  return pending.then((ok) => {
    if (page.frozen !== pending) return false
    if (ok) publish(guest, page, true)
    else page.frozen = undefined
    return ok
  })
}

const notices = new WeakMap<WindowContext['store'], number[]>()

function activeProfile(ctx: WindowContext) {
  if (
    !ctx.ready ||
    ctx.options.mode !== 'browser' ||
    !ctx.store.data.settings.performanceAlerts ||
    ctx.window.isDestroyed() ||
    !ctx.window.isFocused() ||
    ctx.window.isMinimized()
  )
    return
  return ctx.store.data.spaces.find((space) => space.id === ctx.state.spaceId)?.profileId
}

function notify(ctx: WindowContext, candidates: WebContents[], paused: boolean, at: number) {
  const profileId = activeProfile(ctx)
  if (!profileId) return
  const times = recordNotice(notices.get(ctx.store) ?? [], at)
  if (!times) return
  const tabs: PerformanceNotice['tabs'] = []
  for (const guest of candidates) {
    const page = pages.get(guest)
    if (
      !page ||
      fromGuest(guest) !== ctx ||
      launches.get(guest)?.profileId !== profileId ||
      !hidden.has(guest)
    )
      continue
    if (!paused) page.offeredAt = at
    tabs.push({ guestId: guest.id, pageId: page.pageId })
    if (tabs.length === 3) break
  }
  if (!tabs.length) return
  notices.set(ctx.store, times)
  send(ctx, 'performanceNotice', { at, profileId, tabs, paused })
}

// A review is an offer to pause specific still-busy, hidden documents.
// A navigation, editing, a change of window or an active site exception
// can invalidate it while the user is deciding. Retest ownership too.
export async function pauseBusyTabs(ctx: WindowContext, request: { at: number; guests: number[] }) {
  const profileId = activeProfile(ctx)
  if (
    !profileId ||
    !Number.isFinite(request?.at) ||
    !Array.isArray(request.guests) ||
    !request.guests.length ||
    request.guests.length > 3 ||
    autoPause(ctx.store.data.settings)
  )
    return 0
  const now = performance.now()
  if (now < request.at || now - request.at > 60000) return 0
  const protect = protectedPages()
  let owners: ReturnType<typeof rendererProcesses> | undefined
  const pending: Promise<boolean>[] = []
  for (const id of new Set(request.guests)) {
    if (!Number.isSafeInteger(id) || id <= 0 || id > 0x7fffffff) continue
    try {
      const guest = webContents.fromId(id)
      if (
        !guest ||
        !hidden.has(guest) ||
        fromGuest(guest) !== ctx ||
        launches.get(guest)?.profileId !== profileId
      )
        continue
      const page = pages.get(guest)
      if (!page || page.offeredAt !== request.at || page.frozen || page.resuming) continue
      page.offeredAt = undefined
      const sample = page.history
      if (
        !sample ||
        now - sample.at > sampleInterval * 1.5 ||
        !sustainedCPU(sample) ||
        sample.pid !== guest.getOSProcessId() ||
        !eligible(guest, page, protect) ||
        !soleOwner(guest, sample.pid, (owners ??= rendererProcesses()))
      )
        continue
      pending.push(pause(guest, page, true))
    } catch {
      // The window or one of its processes closed during review.
    }
  }
  return (await Promise.all(pending)).filter(Boolean).length
}

function sample() {
  const protect = protectedPages()
  const suggestions = new Map<WindowContext, WebContents[]>()
  let metrics: Map<number, Electron.ProcessMetric> | undefined
  let owners: ReturnType<typeof rendererProcesses> | undefined
  const at = performance.now()
  for (const guest of hidden) {
    const page = pages.get(guest)
    if (!page || page.resuming) continue
    try {
      if (!eligible(guest, page, protect)) {
        void resumeBackgroundPage(guest)
        continue
      }
      const ctx = fromGuest(guest)!
      const automatic = autoPause(ctx.store.data.settings)
      if (page.frozen) {
        if (!automatic && !page.manual) void resumeBackgroundPage(guest)
        continue
      }
      if (guest.debugger.isAttached()) {
        page.history = undefined
        continue
      }
      // Never use the short-term percentage, which belongs to whichever
      // process sampled most recently (for example Task Manager).
      metrics ??= new Map(
        app
          .getAppMetrics()
          .filter((m) => m.type === 'Tab')
          .map((m) => [m.pid, m]),
      )
      const pid = guest.getOSProcessId()
      const metric = metrics.get(pid)
      page.history =
        metric &&
        sampleBackground(page.history, {
          pid,
          created: metric.creationTime,
          at,
          seconds: metric.cpu.cumulativeCPUUsage ?? NaN,
        })
      if (!sustainedCPU(page.history)) continue
      // Subframes can share a process with a completely different tab.
      // Delay enumerating the frame trees until a process is actually hot.
      owners ??= rendererProcesses()
      if (!soleOwner(guest, pid, owners)) {
        page.history = undefined
        continue
      }
      if (automatic) {
        void pause(guest, page).then((ok) => {
          if (ok) notify(ctx, [guest], true, at)
        })
      } else {
        const tabs = suggestions.get(ctx) ?? []
        tabs.push(guest)
        suggestions.set(ctx, tabs)
      }
    } catch {
      // Closing, crashing or changing processes can invalidate a sample.
      page.history = undefined
    }
  }
  for (const [ctx, tabs] of suggestions) notify(ctx, tabs, false, at)
}
