import { app, webContents, type WebContents } from 'electron'
import { taskDocument } from './guests'
import { fromGuest, send, type WindowContext } from './windows'
import { observeTraffic, recentRate } from './taskTraffic'
import type { Task } from '../shared/tasks'
import { findPage } from '../shared/workspace'

type RecordOfTask = { row: Task; guest?: WebContents; owner?: WindowContext }

function label(metric: Electron.ProcessMetric): string {
  switch (metric.type) {
    case 'Tab':
      return 'Renderer'
    case 'GPU':
      return 'GPU Process'
    case 'Utility':
      return metric.name ? 'Utility: ' + metric.name : 'Utility'
    default:
      return metric.type
  }
}

function title(guest: WebContents) {
  return guest
    .getTitle()
    .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .trim()
    .slice(0, 512)
}

// The set of live contents changes on navigation, detach, renderer reuse
// and window handoff. Rebuild it before every operation. Never pass a PID
// to an OS signal function. Only an admitted document in this workspace
// can expose an action, and only when it has the renderer to itself.
function snapshot(ctx: WindowContext) {
  const sole = new Map<number, WebContents | null>()
  const pages = new Map<number, WebContents[]>()
  let complete = true
  for (const guest of webContents.getAllWebContents()) {
    if (guest.isDestroyed() || guest.isCrashed()) continue
    try {
      const pid = guest.getOSProcessId()
      if (pid <= 0) continue
      const group = pages.get(pid) ?? []
      group.push(guest)
      pages.set(pid, group)
      for (const frame of guest.mainFrame.framesInSubtree) {
        if (frame.detached) continue
        const processId = frame.osProcessId
        // An embedded webview is listed both under the browser frame and
        // under its own contents. Count its real owner only once.
        const owner = webContents.fromFrame(frame) ?? null
        const prior = sole.get(processId)
        if (prior === undefined) sole.set(processId, owner)
        else if (prior !== owner) sole.set(processId, null)
      }
    } catch {
      // A disappearing frame cannot supply a reliable process owner.
      // Keep the list readable but wait for a complete sample to enable End.
      complete = false
    }
  }
  const records: RecordOfTask[] = []
  for (const metric of app.getAppMetrics()) {
    const { pid, type, creationTime, memory, cpu } = metric
    const group = pages.get(pid) ?? []
    const row: Task = {
      key: [pid, creationTime, ...group.map((x) => x.id).sort((a, b) => a - b)].join('/'),
      pid,
      kind: type === 'Browser' ? 'browser' : type === 'GPU' ? 'gpu' : 'utility',
      name: label(metric),
      memory: memory.workingSetSize,
      cpu: cpu.percentCPUUsage,
      wakeups: cpu.idleWakeupsPerSecond,
      profile: '',
      canEnd: false,
      canFocus: false,
    }
    const record: RecordOfTask = { row }
    const labels: string[] = []
    for (const guest of group) {
      if (guest.isDestroyed() || guest.isCrashed()) continue
      const owner = fromGuest(guest)
      const doc = taskDocument(guest)
      if (doc && owner) {
        if (ctx.store !== owner.store) continue
        const item = findPage(owner.store.data, doc.pageId)
        const profile = owner.store.data.profiles.find((p) => p.id === doc.profileId)
        const tabName = title(guest) || item?.page.title || 'Untitled'
        if (!labels.length) {
          record.guest = guest
          record.owner = owner
          row.profile = profile?.name ?? ''
          row.canFocus = !!item
          row.kind = 'tab'
          const icon = item?.page.favicon
          if (
            icon &&
            icon.length < 96 * 1024 &&
            /^data:image\/(?:png|webp|jpeg|x-icon);base64,/i.test(icon)
          )
            row.favicon = icon
        }
        labels.push(tabName)
        row.active ||= owner === ctx && doc.active
        observeTraffic(guest.session)
        row.network = (row.network ?? 0) + recentRate(guest)
        row.canEnd = complete && type === 'Tab' && group.length === 1 && sole.get(pid) === guest
      } else if (guest.getURL().startsWith('chrome-extension://') && ctx.options.mode === 'browser') {
        const id = new URL(guest.getURL()).hostname
        const extension = guest.session.extensions.getExtension(id)
        if (extension) {
          row.name = 'Extension: ' + extension.name
          row.kind = 'extension'
        }
      } else if (guest.getURL().startsWith('file:') && type === 'Tab') {
        row.name = owner ? 'Document' : 'Arc Rebuilt'
      } else if (guest.getURL().startsWith('devtools:')) {
        row.name = 'Developer Tools'
      }
    }
    if (labels.length) row.name = 'Tab: ' + labels.join(', ')
    records.push(record)
  }
  return records
}

export function taskList(ctx: WindowContext) {
  return snapshot(ctx).map(({ row }) => row)
}

export function activateTask(ctx: WindowContext, key: string) {
  const match = snapshot(ctx).find(({ row }) => row.key === key && row.canFocus)
  if (!match?.owner || !match.guest || match.owner.window.isDestroyed()) return
  const win = match.owner.window
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  send(match.owner, 'selectGuest', match.guest.id)
}

export function endTasks(ctx: WindowContext, keys: string[]) {
  if (!Array.isArray(keys) || !keys.length || keys.some((k) => typeof k !== 'string')) return 0
  const targets = new Set(keys)
  const tasks = snapshot(ctx).filter(({ row }) => targets.has(row.key))
  // PID, start time and live app identities must still agree. Fail the
  // entire selection if any task changed or includes a protected renderer.
  if (
    tasks.length !== targets.size ||
    tasks.some(
      ({ row, guest }) =>
        !row.canEnd ||
        !guest ||
        guest.isDestroyed() ||
        guest.isCrashed() ||
        guest.getOSProcessId() !== row.pid,
    )
  )
    return 0
  let ended = 0
  for (const { guest, row } of tasks) {
    if (!guest || guest.isDestroyed() || guest.isCrashed() || guest.getOSProcessId() !== row.pid)
      continue
    guest.forcefullyCrashRenderer()
    ended++
  }
  return ended
}
