import { app, type WebContents } from 'electron'
import { sampleBackground, sampleInterval, sustainedCPU, type CPUHistory } from '../shared/backgroundCPU'
import { keepAlive } from '../shared/pageRetention'
import { webURL } from '../shared/urls'
import { fromGuest, windows, whenDestroyed, whenMoved, whenMainNavigation } from './windows'
import { rendererProcesses } from './renderers'
import { downloading } from './downloads'

interface Activity {
  pageId: string
  edited: () => boolean
  history?: CPUHistory
  frozen?: Promise<boolean>
  resuming?: Promise<void>
}

const pages = new WeakMap<WebContents, Activity>()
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
  if (!page.frozen) return page.resuming
  const frozen = page.frozen
  page.frozen = undefined
  // Chromium resumes on show. Also resume a hidden tab before checking
  // beforeunload, transferring it, or turning off Memory Saver.
  page.resuming = frozen
    .then(async (ok) => {
      if (ok) await lifecycle(guest, 'active')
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

function eligible(guest: WebContents, page: Activity, protect: Set<string>) {
  const ctx = fromGuest(guest)
  if (
    !ctx?.ready ||
    ctx.options.mode !== 'browser' ||
    !ctx.store.data.settings.sleepMinutes ||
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
  return !!webURL(url) && !keepAlive(url)
}

function sample() {
  const protect = protectedPages()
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
      if (page.frozen) continue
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
      const group = owners.pages.get(pid)
      if (
        !owners.complete ||
        owners.sole.get(pid) !== guest ||
        group?.length !== 1 ||
        group[0] !== guest
      ) {
        page.history = undefined
        continue
      }
      page.history = undefined
      const pending = lifecycle(guest, 'frozen')
      page.frozen = pending
      void pending.then((ok) => {
        if (!ok && page.frozen === pending) page.frozen = undefined
      })
    } catch {
      // Closing, crashing or changing processes can invalidate a sample.
      page.history = undefined
    }
  }
}
