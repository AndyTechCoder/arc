import { BrowserWindow, Menu, MenuItem, nativeTheme, screen, session } from 'electron'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import {
  taskColumns,
  taskSettings,
  type TaskAction,
  type TaskColumn,
  type TaskSettings,
  type TaskUpdate,
} from '../shared/tasks'
import { activateTask, endTasks, taskList } from './tasks'
import type { WindowContext } from './windows'
import { restoreFrame } from './windowSession'

const managers = new WeakMap<
  WindowContext['store'],
  { win: BrowserWindow; activate: (owner: WindowContext) => void }
>()
const mac = process.platform === 'darwin'
const key = 'task-manager-view'
function supports(ctx: WindowContext) {
  return (
    !ctx.window.isDestroyed() && ['browser', 'blank', 'incognito', 'little'].includes(ctx.options.mode)
  )
}

function save(ctx: WindowContext, raw: TaskSettings, win?: BrowserWindow) {
  const prefs = taskSettings(raw)
  if (!supports(ctx)) return
  if (win && !win.isDestroyed() && win.isAlwaysOnTop() !== prefs.floating)
    win.setAlwaysOnTop(prefs.floating, 'floating')
  ctx.library.put(key, prefs)
}

function columnsMenu(ctx: WindowContext, raw: TaskSettings, win?: BrowserWindow) {
  const settings = taskSettings(raw)
  return new Promise<TaskUpdate>((resolve) => {
    const apply = (next: TaskSettings) => {
      const prefs = taskSettings(next)
      save(ctx, prefs, win)
      resolve({ settings: prefs })
    }
    const menu = Menu.buildFromTemplate([
      ...(Object.keys(taskColumns) as TaskColumn[]).map((column) => {
        const checked = settings.columns.includes(column)
        return {
          type: 'checkbox' as const,
          label: taskColumns[column],
          checked,
          enabled: !checked || settings.columns.length > 1,
          click: () =>
            apply({
              ...settings,
              columns: checked
                ? settings.columns.filter((c) => c !== column)
                : [...settings.columns, column],
            }),
        }
      }),
    ])
    if (win) {
      menu.append(new MenuItem({ type: 'separator' }))
      menu.append(
        new MenuItem({
          type: 'checkbox',
          label: 'Always on Top',
          checked: settings.floating,
          click: () => apply({ ...settings, floating: !settings.floating }),
        }),
      )
    }
    menu.popup({ window: win ?? ctx.window, callback: () => resolve({}) })
  })
}

export function taskRequest(
  ctx: WindowContext,
  action: TaskAction,
  win?: BrowserWindow,
): Promise<TaskUpdate> | TaskUpdate {
  if (!supports(ctx)) return {}
  switch (action.kind) {
    case 'list':
      return { rows: taskList(ctx) }
    case 'start':
      return {
        rows: taskList(ctx),
        settings: taskSettings(ctx.library.get(key, {})),
        mac,
      }
    case 'settings':
      save(ctx, action.settings, win)
      return {}
    case 'menu':
      return columnsMenu(ctx, action.settings, win)
    case 'focus':
      activateTask(ctx, action.key)
      return {}
    case 'end': {
      const ended = endTasks(ctx, action.keys)
      return {
        message: ended
          ? ended === 1
            ? 'Task ended'
            : ended + ' tasks ended'
          : 'The selection changed. Select a tab and try again.',
      }
    }
    default:
      return {}
  }
}

// Keep an isolated, in-memory partition per workspace. Reopening the panel
// many times must not allocate an extra Chromium network context each time.
const panelSessions = new WeakMap<WindowContext['store'], Electron.Session>()
function panelSession(ctx: WindowContext) {
  const existing = panelSessions.get(ctx.store)
  if (existing) return existing
  const isolated = session.fromPartition('tasks-' + randomUUID(), { cache: false })
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_sender, _permission, callback) => callback(false))
  isolated.webRequest.onBeforeRequest((request, done) =>
    done({ cancel: !request.url.startsWith('file:') }),
  )
  panelSessions.set(ctx.store, isolated)
  return isolated
}

// Use a separate, non-modal desktop window so the current tab keeps
// painting. This renderer has no access to the browser's general bridge.
export function openTaskManager(ctx: WindowContext) {
  if (!supports(ctx)) return
  const existing = managers.get(ctx.store)
  if (existing && !existing.win.isDestroyed()) {
    existing.activate(ctx)
    return
  }
  const location = join(__dirname, 'tasks.html')
  const url = pathToFileURL(location).href
  const isolated = panelSession(ctx)
  const prefs = taskSettings(ctx.library.get(key, {}))
  const minimum = { width: 510, height: 260 }
  const frame = restoreFrame(
    ctx.library.get(key + '-bounds', null),
    screen.getAllDisplays().map((d) => d.workArea),
    minimum,
  )
  const win = new BrowserWindow({
    title: 'Task Manager',
    ...(frame ?? { width: 640, height: 338 }),
    minWidth: minimum.width,
    minHeight: minimum.height,
    useContentSize: !frame,
    show: false,
    fullscreenable: false,
    autoHideMenuBar: true,
    alwaysOnTop: prefs.floating,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#202124' : '#ffffff',
    webPreferences: {
      preload: join(__dirname, 'task-panel.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      session: isolated,
      webSecurity: true,
      devTools: false,
      spellcheck: false,
      disableDialogs: true,
    },
  })
  const web = win.webContents
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-navigate', (event) => event.preventDefault())
  web.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      (mac ? input.meta : input.control) &&
      input.key.toLowerCase() === 'w'
    ) {
      event.preventDefault()
      win.close()
    }
  })
  web.ipc.handle('tasks:request', (event, action: TaskAction) => {
    if (
      win.isDestroyed() ||
      web.isDestroyed() ||
      event.sender !== web ||
      event.senderFrame !== web.mainFrame ||
      web.getURL() !== url
    )
      return {}
    return taskRequest(ctx, action, win)
  })
  const destroy = () => {
    if (!win.isDestroyed()) win.destroy()
  }
  const activate = (owner: WindowContext) => {
    if (ctx !== owner) {
      ctx.window.off('closed', destroy)
      ctx = owner
      ctx.window.once('closed', destroy)
    }
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    web.send('tasks:select')
  }
  managers.set(ctx.store, { win, activate })
  ctx.window.once('closed', destroy)
  // AppKit and other window managers may skip the native close callback
  // for window.close(). Retain only the latest unmaximized desktop frame.
  let normal = frame
  const remember = () => {
    if (!win.isDestroyed() && !win.isMaximized() && !win.isMinimized() && !win.isFullScreen())
      normal = win.getBounds()
  }
  win.on('move', remember)
  win.on('resize', remember)
  win.once('closed', () => {
    if (managers.get(ctx.store)?.win === win) managers.delete(ctx.store)
    if (normal && supports(ctx)) ctx.library.put(key + '-bounds', normal)
    ctx.window.off('closed', destroy)
  })
  web.once('render-process-gone', destroy)
  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return
    win.show()
    win.focus()
  })
  void win.loadFile(location).catch(destroy)
}
