import type { Rectangle } from 'electron'
import { pruneListings } from '../shared/folderListing'
import { browserGeometry } from './player'
import { MIN_WIDTH, MAX_WIDTH } from '../shared/sidebar'
import { tabById, tabsIn, DEFAULT_WIDTH } from '../shared/workspace'
import type { ID, Workspace } from '../shared/types'
import type { WindowLayout, WindowSelections } from '../shared/bridge'
import type { LibraryDB, WorkspaceStore } from './storage'
import type { WindowContext } from './windows'

export interface SavedWindow {
  spaceId: ID
  selected: WindowSelections
  selectedPanes?: Record<ID, ID>
  layout: WindowLayout
  frame: Rectangle
  stayOnTop?: boolean
  maximized: boolean
  fullscreen: boolean
  minimized: boolean
}
export interface Reopening extends SavedWindow {
  blank?: import('../shared/standalone').BlankSidebar
  active: ID | null
  inactive: boolean
  sharedTab: boolean
}

const key = 'browser-windows-v1'
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

// Use the screen with the largest intersection. Preserve negative origins
// on a left-hand monitor, and bring lost title bars back after undocking.
export function restoreFrame(
  value: unknown,
  displays: Rectangle[],
  minimum = { width: 590, height: 360 },
): Rectangle | undefined {
  if (!object(value) || !displays.length) return
  const { x, y, width, height } = value
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height) || width <= 0 || height <= 0) return
  let area = displays[0],
    overlap = 0
  for (const r of displays) {
    const dx = Math.min(x + width, r.x + r.width) - Math.max(x, r.x)
    const dy = Math.min(y + height, r.y + r.height) - Math.max(y, r.y)
    if (dx > 0 && dy > 0 && dx * dy > overlap) {
      area = r
      overlap = dx * dy
    }
  }
  const w = clamp(Math.round(width), minimum.width, area.width)
  const h = clamp(Math.round(height), minimum.height, area.height)
  return {
    width: w,
    height: h,
    x: clamp(Math.round(x), area.x, area.x + area.width - w),
    y: clamp(Math.round(y), area.y, area.y + area.height - h),
  }
}

function flags(source: unknown, valid: (key: ID) => boolean) {
  if (!object(source)) return {}
  return Object.fromEntries(
    Object.entries(source).filter(([id, value]) => typeof value === 'boolean' && valid(id)),
  ) as Record<ID, boolean>
}

export function restoreWindows(raw: unknown, data: Workspace, displays: Rectangle[]): Reopening[] {
  if (!Array.isArray(raw) || !data.onboarded || !data.settings.restoreTabs) return []
  const tabs = new Map(data.spaces.map((s) => [s.id, new Set(tabsIn(data, s))]))
  const out: Reopening[] = []
  const activeTabs = new Set<ID>()
  for (const item of raw) {
    if (!object(item) || !object(item.layout) || !object(item.selected)) continue
    const space = data.spaces.find((s) => s.id === item.spaceId)
    const frame = restoreFrame(item.frame, displays)
    if (!space || !frame) continue
    const selected: WindowSelections = {}
    for (const [id, value] of Object.entries(item.selected)) {
      const allowed = tabs.get(id)
      if (!allowed) continue
      if (value === null) selected[id] = null
      else if (typeof value === 'string' && allowed.has(value) && !tabById(data, value)?.sleeping)
        selected[id] = value
    }
    const selectedPanes: Record<ID, ID> = {}
    if (object(item.selectedPanes))
      for (const [id, tabId] of Object.entries(selected)) {
        const tab = tabById(data, tabId)
        const pane = item.selectedPanes[id]
        if (
          typeof pane === 'string' &&
          tab &&
          tab.pages.length > 1 &&
          tab.pages.some((p) => p.id === pane)
        )
          selectedPanes[id] = pane
      }
    const active = selected[space.id] === undefined ? space.activeId : selected[space.id]
    const { sidebarWidth, toolbar, sidebarHidden, folders, collapsed, peeked, foldedGroups } =
      item.layout
    const rowState = {
      folders: flags(folders, (id) => data.items[id]?.kind === 'folder'),
      collapsed: flags(collapsed, (id) => tabs.has(id)),
      ...(object(foldedGroups) ? { foldedGroups: flags(foldedGroups, () => true) } : {}),
      ...(object(peeked) ? { peeked: { ...peeked } as Record<ID, ID[]> } : {}),
    }
    pruneListings(data, rowState)
    out.push({
      frame,
      spaceId: space.id,
      selected,
      ...(Object.keys(selectedPanes).length ? { selectedPanes } : {}),
      active,
      inactive: !!out.length,
      sharedTab: !!active && activeTabs.has(active),
      stayOnTop: item.stayOnTop === true,
      maximized: item.maximized === true,
      minimized: item.minimized === true && out.length > 0,
      fullscreen: item.fullscreen === true,
      layout: {
        sidebarWidth: finite(sidebarWidth)
          ? clamp(Math.round(sidebarWidth), MIN_WIDTH, Math.min(MAX_WIDTH, Math.floor(frame.width / 2)))
          : DEFAULT_WIDTH,
        toolbar: toolbar === true,
        sidebarHidden: sidebarHidden === true,
        ...rowState,
      },
    })
    if (active) activeTabs.add(active)
  }
  return out
}

// Save only durable browser state. URLs, history and actual page state are
// handled separately. A window snapshot contains no pages or form content.
export class WindowSession {
  private timer?: NodeJS.Timeout
  private finishing = false
  private hasBrowser = false
  constructor(
    private db: LibraryDB,
    private store: WorkspaceStore,
    private contexts: () => Iterable<WindowContext>,
    private recent: () => number | undefined,
  ) {}

  previous(displays: Rectangle[]) {
    try {
      return restoreWindows(this.db.get<unknown>(key, []), this.store.data, displays)
    } catch (error) {
      console.warn('Unable to restore the previous window layout', error)
      return []
    }
  }

  track(ctx: WindowContext) {
    if (ctx.options.mode !== 'browser') return
    this.hasBrowser = true
    ctx.windowChanged = this.changed
    const win = ctx.window
    win.on('resize', this.changed)
    win.on('move', this.changed)
    win.on('always-on-top-changed', this.changed)
    win.on('focus', this.changed)
    win.on('minimize', this.changed)
    win.on('restore', this.changed)
    win.on('enter-full-screen', this.changed)
    win.on('leave-full-screen', this.changed)
    win.on('closed', this.changed)
    this.changed()
  }

  private changed = () => {
    if (this.finishing) return
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.save(), 250)
    this.timer.unref()
  }

  private save() {
    if (!this.hasBrowser) return
    const list: SavedWindow[] = []
    const recent = this.recent()
    if (this.store.data.onboarded && this.store.data.settings.restoreTabs) {
      for (const ctx of this.contexts()) {
        const win = ctx.window
        if (ctx.options.mode !== 'browser') continue
        // During a Mac close, AppKit can release the backing window before
        // Electron dispatches "closed" or isDestroyed() changes. One disappearing
        // window must not interrupt the snapshot of other live windows.
        try {
          if (win.isDestroyed() || win.webContents.isDestroyed()) continue
          const { spaceId, layout, selected } = ctx.state
          const entry: SavedWindow = {
            ...browserGeometry(ctx),
            stayOnTop: win.isAlwaysOnTop(),
            minimized: win.isMinimized(),
            spaceId,
            layout,
            selected: selected ?? {},
            ...(ctx.state.selectedPanes && Object.keys(ctx.state.selectedPanes).length
              ? { selectedPanes: ctx.state.selectedPanes }
              : {}),
          }
          if (win.webContents.id === recent) list.unshift(entry)
          else list.push(entry)
        } catch (error) {
          if (!(error instanceof Error && error.message === 'Object has been destroyed'))
            console.warn('Unable to read a window layout', error)
        }
      }
    }
    const firstOpen = list.findIndex((item) => !item.minimized)
    if (firstOpen > 0) list.unshift(list.splice(firstOpen, 1)[0])
    try {
      this.db.put(key, list)
    } catch (error) {
      // Never turn an overlapping writer into an uncaught timer exception.
      // Snapshot the latest windows on retry, not the stale list above.
      const code = (error as { errcode?: number })?.errcode
      const primary = typeof code === 'number' ? code & 0xff : 0
      if (!this.finishing && (primary === 5 || primary === 6)) this.changed()
      else console.warn('Unable to save the window layout', error)
    }
  }

  // before-quit runs before any individual 'close' handlers. Don't let
  // those events overwrite the session with a sequence of shorter lists.
  finish() {
    clearTimeout(this.timer)
    this.finishing = true
    this.save()
  }
}
