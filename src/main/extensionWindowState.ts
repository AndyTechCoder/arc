import { screen, type BaseWindow, type Rectangle, type Session } from 'electron'
import {
  extensionCaller,
  extensionHost,
  handleBrowserRequest,
  selectedExtensionProfile,
} from './extensionHost'
import { windowEdit } from './extensionWindowFrame'
import { callingWindow, extensionWindowType } from './extensionWindowQueries'
import { browserFullScreen, setBrowserFullScreen } from './fullscreen'
import { browserGeometry, playingFullScreen } from './player'
import { sheetActive } from './sheets'
import type { WindowContext } from './windows'

function sameFrame(a: Rectangle, b: Rectangle) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

// Some window managers acknowledge changes asynchronously. Wait for
// native state before applying the next operation, particularly a move
// following a transition out of a full-screen macOS Space.
async function until(win: BaseWindow, complete: () => boolean) {
  const end = performance.now() + 3500
  while (!win.isDestroyed()) {
    if (complete()) return
    if (performance.now() >= end) break
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw Error('The system could not change the window state.')
}

export function bindWindowState(ses: Session, profileId: string, candidates: () => WindowContext[]) {
  const host = extensionHost(ses)
  const api = host?.api?.windows
  if (!host?.ctx || !api) return
  const { store, router } = host.ctx
  const context = (win: BaseWindow) => candidates().find((c) => c.window === win)

  // The host creates the initial snapshot before it has registered all
  // tabs. Refresh on return, and use the same type and presentation for
  // queries, creation and later event payloads.
  const snapshot = api.createWindowDetails.bind(api)
  api.createWindowDetails = (win) => {
    const details = snapshot(win)
    details.type = extensionWindowType(win)
    const ctx = context(win)
    if (win.isMinimized()) details.state = 'minimized'
    else if (ctx && browserFullScreen(ctx)) details.state = 'fullscreen'
    return details
  }
  handleBrowserRequest(ses, 'windows.create', async (original, event, raw = {}) => {
    const created = (await original(event, raw)) as chrome.windows.Window
    const win = created.id !== undefined && store.getWindowById(created.id)
    if (!win) throw Error('The new window has closed.')
    return api.createWindowDetails(win)
  })

  // Losing focus and being the last focused browser are distinct. A
  // settings window or another app should produce WINDOW_ID_NONE without
  // losing the target of a background script's getLastFocused().
  let focused = -1
  const attention = new WeakSet<BaseWindow>()
  const focus = (id: number) => {
    if (id !== -1) {
      const win = store.getWindowById(id)
      if (!win) return
      if (attention.delete(win)) win.flashFrame(false)
      store.lastFocusedWindowId = id
    }
    if (focused === id) return
    focused = id
    router.broadcastEvent('windows.onFocusChanged', id)
  }
  api.onFocusChanged = focus
  const resized = api.onBoundsChanged.bind(api)
  const commit = new WeakMap<BaseWindow, () => void>()
  api.onBoundsChanged = (id) => {
    const win = store.getWindowById(id)
    if (win) commit.get(win)?.()
  }
  store.on('window-added', (win) => {
    const id = win.id
    if (win.isFocused()) focus(id)
    const blur = () =>
      setImmediate(() => {
        if (focused !== id) return
        const next = [...store.windows].find((w) => !w.isDestroyed() && w.isFocused())
        focus(next?.id ?? -1)
      })
    let last = win.getBounds()
    let timer: NodeJS.Timeout | undefined
    const changed = () => {
      clearTimeout(timer)
      if (win.isDestroyed() || !store.windows.has(win)) return
      const rect = win.getBounds()
      if (sameFrame(last, rect)) return
      last = rect
      resized(id)
    }
    commit.set(win, changed)
    // macOS and Windows supply final move/resize notifications. The
    // quiet period covers programmatic changes and Linux desktops.
    const schedule = () => {
      clearTimeout(timer)
      timer = setTimeout(changed, 150)
    }
    win.on('move', schedule)
    win.on('resize', schedule)
    win.on('moved', changed)
    win.on('blur', blur)
    win.once('closed', () => {
      clearTimeout(timer)
      blur()
    })
  })

  const pending = new WeakMap<BaseWindow, Promise<unknown>>()
  handleBrowserRequest(ses, 'windows.update', (_original, event, id, raw) => {
    const requested = id === -2 ? (callingWindow(ses, event)?.id ?? store.lastFocusedWindowId) : id
    const win = typeof requested === 'number' && store.getWindowById(requested)
    const ctx = win && context(win)
    if (!win || !ctx) throw Error('No matching window in this Profile.')
    const ext = extensionCaller(event)
    const confirm = () => {
      if (
        !store.windows.has(win) ||
        !selectedExtensionProfile(ctx, profileId) ||
        !ses.extensions.getExtension(ext.id)
      )
        throw Error('Window is no longer available in this Profile.')
      if (playingFullScreen(ctx) || sheetActive(ctx)) throw Error('The window is currently busy.')
    }
    const change = async () => {
      confirm()
      const [width, height] = win.getMinimumSize()
      const { state, focused, drawAttention, frame } = windowEdit(
        raw,
        browserGeometry(ctx).frame,
        screen.getAllDisplays().map((d) => d.workArea),
        { width, height },
      )
      if ((state || frame || focused) && state !== 'minimized' && win.isMinimized()) {
        win.restore()
        await until(win, () => !win.isMinimized())
        confirm()
      }
      if ((frame || state) && state !== 'fullscreen' && browserFullScreen(ctx)) {
        setBrowserFullScreen(ctx, false)
        await until(win, () => !browserFullScreen(ctx))
        confirm()
      }
      if ((frame || state === 'normal') && win.isMaximized()) {
        win.unmaximize()
        await until(win, () => !win.isMaximized())
        confirm()
      }
      if (frame) win.setBounds(frame, false)
      if (state === 'minimized') {
        win.minimize()
        await until(win, () => win.isMinimized())
      } else if (state === 'maximized') {
        win.maximize()
        await until(win, () => win.isMaximized())
      } else if (state === 'fullscreen') {
        setBrowserFullScreen(ctx, true, false)
        await until(win, () => browserFullScreen(ctx))
      }
      confirm()
      if (focused === true) {
        if (!win.isVisible()) win.show()
        win.focus()
      } else if (focused === false && win.isFocused()) win.blur()
      if (drawAttention !== undefined) {
        const on = drawAttention && !win.isFocused()
        if (on) attention.add(win)
        else attention.delete(win)
        win.flashFrame(on)
      }
      confirm()
      const result = { ...api.createWindowDetails(win) }
      delete result.tabs
      return result
    }
    const job = (pending.get(win) ?? Promise.resolve()).then(change, change)
    pending.set(win, job)
    return job
  })
}
