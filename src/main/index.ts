import { askApplicationSync } from './browserQuestions'
import { appIconFile } from '../shared/appIcons'
import { stopCommandScopes, syncCommandScopes } from './extensionScope'
import { grantFile } from './localDocuments'
import { selectedPath } from './finderReference'
import { isWebLocation, readWebLocation } from './webLocation'
import { moveDocumentPanel } from './documentMotion'
import { videoScroll } from './videoPicture'
import { expectWindowTab, observeWindowPicture } from './windowPicture'
import { startSidebarSync, syncFocusChanged } from './sync/service'
import { nativeMode } from './nativePage'
import { beginFrameClose, focusedHost, desktopFrame, onFrameLoad } from './desktopFrame'
import {
  app,
  globalShortcut,
  nativeTheme,
  powerMonitor,
  protocol,
  screen,
  type Rectangle,
} from 'electron'
import { reviewUnusedPermissions, watchUnusedPermissions } from './permissionReview'
import { watchSiteBlockExpiry } from './siteBlockExpiry'
import { join } from 'node:path'
import { produceWithPatches } from 'immer'
import { archivePatches } from '../shared/archivePatches'
import { existsSync, mkdirSync } from 'node:fs'
import { flushExtensionMenus } from './extensionMenuState'
import { startExtensionIcons } from './extensions'
import { setExtensionOpener } from './extensionWindows'
import { appKit, browserLightPosition } from './appKit'
import { browserFullScreen, observeFullScreen, setBrowserFullScreen } from './fullscreen'
import { allowGuests, scrollPhase } from './guests'
import { askSheet } from './sheets'
import { updateLittleMenus } from './dockMenu'
import { guardWindow, guardQuit } from './unload'
import { WindowSession, type Reopening } from './windowSession'
import { welcomeBounds } from './welcome'
import { littleBounds, observeLittle, openLittle } from './littleWindow'
import { LittleShortcut } from './littleShortcut'
import { littleMinimum } from '../shared/littleFrame'
import { startMediaProtocol } from './files'
import { incomingEmail } from '../shared/appLinks'
import { receiveEmail } from './incomingMail'
import { showLaunchShimmer, syncUpdateChecks } from './updateNotices'
import { applyIcon, serveIPC } from './ipc'
import { checkForUpdates } from './updates'
import { maxDisabledByPolicy } from './maxPolicy'
import { stopInstant } from './instantLinks'
import { stopPreview } from './hoverSummary'
import { observeAppearance } from './appearance'
import { refreshEssential } from './essential'
import { activateMenu, installMenu, syncViewMenu } from './menus'
import { recoverSwitch } from './arcSwitch/journal'
import { LibraryDB, WorkspaceStore } from './storage'
import { startResolver } from './resolver'
import { windows, send, broadcast, type WindowContext } from './windows'
import { startGraphics } from './graphics'
import { startCookieControls } from './thirdPartyCookies'
import { cancelDownloads, downloadsDirectory } from './downloads'
import { installAppleEvents } from './scripting/service'
import { separateWorkspace } from '../shared/standalone'
import {
  archiveTab,
  createWorkspace,
  littleSpace,
  pageFor,
  profileFor,
  tabById,
  tabFor,
  uid,
} from '../shared/workspace'
import { documentURL, linkDestination, webURL } from '../shared/urls'
import type { WindowOptions, WindowLayout } from '../shared/bridge'
import type { Appearance } from '../shared/types'

const mac = process.platform === 'darwin'
const testing = !app.isPackaged && process.env.ARC_TEST_PROFILE
// Do not let an Electron error dialog hang a headless test run.
if (testing)
  process.on('uncaughtException', (error) => {
    console.error('Uncaught exception', error)
    app.exit(1)
  })
const home = testing || join(app.getPath('appData'), 'Arc Rebuilt')
app.setPath('userData', home)
startGraphics(home)
startCookieControls(home)
if (testing) {
  const downloads = join(home, 'Downloads')
  mkdirSync(downloads, { recursive: true })
  app.setPath('downloads', downloads)
}
app.setName('Arc Rebuilt')
protocol.registerSchemesAsPrivileged([
  {
    // Electron needs this scheme registered before extension workers start.
    // The per-Profile handler responds only to single-use image requests.
    scheme: 'arc-favicon',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      allowServiceWorkers: true,
    },
  },
  { scheme: 'arc-file', privileges: { standard: true, secure: true, stream: true } },
  {
    scheme: 'arc-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  },
])

let workspace: WorkspaceStore
let library: LibraryDB
let windowSession: WindowSession
let lastBrowserId: number | undefined
const pending: string[] = []
const pendingFiles: string[] = []

// A frame can still be visible between an accepted 'close' and 'closed'.
// In that interval a Dock click must neither raise it nor let it hide the
// last browser. A window waiting for an unload decision still counts.
const departing = new WeakSet<WindowContext>()
function available(ctx: WindowContext) {
  return !departing.has(ctx) && !ctx.window.isDestroyed()
}

function recentBrowser(spaceId?: string) {
  const recent = lastBrowserId !== undefined ? windows.get(lastBrowserId) : undefined
  const matches = (w: WindowContext) =>
    w.options.mode === 'browser' && available(w) && (!spaceId || w.state.spaceId === spaceId)
  if (recent && matches(recent)) return recent
  return [...windows.values()].filter(matches).sort((a, b) => (b.lastFocus ?? 0) - (a.lastFocus ?? 0))[0]
}

function mainBrowser(spaceId?: string, incoming?: 'tab'): WindowContext {
  const ctx = recentBrowser(spaceId) ?? recentBrowser() ?? open({ mode: 'browser', spaceId })
  if (ctx.firstPaint) return ctx
  if (incoming) expectWindowTab(ctx)
  if (ctx.window.isMinimized()) ctx.window.restore()
  ctx.window.show()
  ctx.window.focus()
  return ctx
}

function confirmQuit(relaunch: boolean) {
  // The introduction has no browsing windows to close. Documents and
  // transfers still get their independent checks in guardQuit.
  if (!workspace.data.onboarded || !workspace.data.settings.warnBeforeQuit) return true
  const visible = [...windows.values()].filter(
    (c) =>
      c.ready &&
      !c.window.isDestroyed() &&
      c.window.isVisible() &&
      !c.window.isMinimized() &&
      !c.window.webContents.isCrashed(),
  )
  const ctx =
    visible.find((c) => c.window.isFocused()) ??
    visible.find((c) => c.options.mode === 'browser') ??
    visible[0]
  // The Mac application may still be running with no open windows.
  if (!ctx)
    return (
      askApplicationSync(undefined, {
        type: 'question',
        buttons: ['Cancel', relaunch ? 'Relaunch' : 'Quit'],
        defaultId: 1,
        cancelId: 0,
        message: relaunch ? 'Relaunch Arc?' : 'Quit Arc?',
        detail: 'All open windows will close.',
      }) === 1
    )
  if (!ctx.window.isFocused()) ctx.window.focus()
  return askSheet(ctx, { id: uid(), kind: 'quit', relaunch }).then((choice) => {
    if (choice === 'suppress') {
      const [, patches] = produceWithPatches(workspace.data, (d) => {
        d.settings.warnBeforeQuit = false
      })
      if (!workspace.commit(workspace.revision, patches))
        broadcast(workspace, 'patch', { revision: workspace.revision, patches })
    }
    return choice !== 'cancel'
  })
}

const littleKey = new LittleShortcut(globalShortcut, mac, () => open({ mode: 'little' }))
function registerLittle(value: boolean) {
  return littleKey.set(value, workspace.data.settings.shortcuts)
}

function syncLittleShortcut() {
  // A key recorder needs the key even when it is currently global.
  const recording = [...windows.values()].some((ctx) => ctx.captureKeys)
  const registered = registerLittle(!recording && workspace.data.settings.globalLittle)
  syncCommandScopes()
  if (registered) return
  // Keep the new local shortcut, but never show a failed or stale
  // registration as active. All windows must agree on the switch.
  const [, patches] = produceWithPatches(workspace.data, (data) => {
    data.settings.globalLittle = false
  })
  if (!patches.length || workspace.commit(workspace.revision, patches)) return
  broadcast(workspace, 'patch', { revision: workspace.revision, patches })
  const owner = [...windows.values()].find((ctx) => ctx.options.mode === 'settings')
  if (owner) send(owner, 'toast', 'Little Arc’s shortcut is unavailable in other apps.')
}

async function externalFile(input: string) {
  if (!workspace) {
    pendingFiles.push(input)
    return
  }
  const path = selectedPath(input)
  if (!path) {
    send(mainBrowser(), 'toast', 'This file could not be opened.')
    return
  }
  if (isWebLocation(path)) {
    const link = await readWebLocation(path)
    if (link) external(link.url)
    else send(mainBrowser(), 'toast', 'This shortcut does not contain a valid web address.')
    return
  }
  const target = workspace.data.settings.littleArc
    ? open({ mode: 'little' })
    : mainBrowser(undefined, 'tab')
  const file = await grantFile(target, path).catch(() => undefined)
  if (file) send(target, 'link', { url: file.url, where: 'foreground' })
  else send(target, 'toast', 'This file could not be opened.')
}

function external(url: string) {
  const mail = /^mailto:/i.test(url) ? incomingEmail(url) : undefined
  if (!mail && !webURL(url)) return
  if (!workspace) {
    if (!mail || pending.length < 8) pending.push(url)
    return
  }
  if (mail) return receiveEmail(mainBrowser(), mail)
  const data = workspace.data
  const recent = recentBrowser()?.state.spaceId ?? data.lastSpaceId
  const destination = linkDestination(data, url, true, recent)
  if (!destination) {
    send(
      mainBrowser(),
      'toast',
      'Review the destination in Air Traffic Control before opening this link.',
    )
    return
  }
  const route = destination.target
  if (route === 'little') {
    const saved = destination.profileId ?? library.profileForLink(url)
    const preferred = data.profiles.find((p) => p.id === saved)
    const space = littleSpace(data, recent, preferred?.id)
    const profileId = preferred?.id ?? space.profileId
    const existing = [...windows.values()].find(
      (w) =>
        w.options.mode === 'little' && w.options.profileId === profileId && w.state.little?.url === url,
    )
    if (existing) {
      existing.window.show()
      return
    }
    open({ mode: 'little', url, spaceId: space.id, profileId: preferred?.id })
  } else
    send(mainBrowser(route === 'current' ? undefined : route, 'tab'), 'link', {
      url,
      spaceId: route === 'current' ? undefined : route,
      where: 'foreground',
    })
}

function bounds(options: WindowOptions) {
  const area = screen.getPrimaryDisplay().workArea
  const settings = options.mode === 'settings'
  const size = {
    width: Math.min(area.width, settings ? 684 : 1280),
    height: Math.min(area.height, settings ? 650 : 832),
  }
  if (settings)
    return {
      ...size,
      x: area.x + Math.round((area.width - size.width) / 2),
      y: area.y + Math.round((area.height - size.height) * 0.2),
    }
  if (options.mode === 'incognito') return size
  const saved = library.get<Rectangle | null>('bounds', null)
  if (
    !saved ||
    !screen
      .getAllDisplays()
      .some(
        ({ workArea: r }) =>
          saved.x + 80 < r.x + r.width &&
          saved.x + saved.width > r.x + 80 &&
          saved.y >= r.y - 4 &&
          saved.y + 60 < r.y + r.height,
      )
  )
    return size
  if ([...windows.values()].some((c) => c.options.mode === 'browser')) {
    saved.x += 22
    saved.y += 22
  }
  return saved
}

function open(options: WindowOptions, reopen?: Partial<Reopening>, atLaunch = false): WindowContext {
  const { mode } = options
  const isPrivate = mode === 'incognito'
  const settings = mode === 'settings'
  const little = mode === 'little'
  const cursor = little ? screen.getCursorScreenPoint() : undefined
  if (settings) {
    const existing = [...windows.values()].find((w) => w.options.mode === 'settings' && available(w))
    if (existing) {
      existing.window.show()
      if (options.section) send(existing, 'command', 'settings:' + options.section)
      return existing
    }
  }
  const separate = mode === 'blank' || isPrivate
  const openingProfile =
    options.profileId ??
    workspace.data.spaces.find((s) => s.id === recentBrowser()?.state.spaceId)?.profileId
  const store = separate
    ? new WorkspaceStore(
        undefined,
        separateWorkspace(
          workspace.data,
          mode,
          isPrivate ? openingProfile : options.profileId,
          reopen?.blank,
        ),
      )
    : workspace
  const db = isPrivate ? new LibraryDB() : library
  const previous = recentBrowser()
  const last = previous?.state
  const fullscreen =
    reopen?.fullscreen ??
    (mode === 'browser' && options.command === 'newTab' && previous && browserFullScreen(previous))
  const prefs = store.data.settings
  const layout =
    reopen?.layout ??
    last?.layout ??
    db.get<WindowLayout>('window-layout', {
      sidebarWidth: prefs.sidebarWidth,
      sidebarHidden: prefs.sidebarHidden,
      toolbar: prefs.toolbar,
      folders: {},
      collapsed: {},
    })
  const spaceId = separate
    ? store.data.lastSpaceId
    : (options.spaceId ?? last?.spaceId ?? store.data.lastSpaceId)
  options.spaceId = spaceId
  const littleAffinity = little && !!options.profileId
  if (little) options.profileId = profileFor(store.data, littleSpace(store.data, spaceId), options).id
  if (separate) options.profileId = store.data.profiles[0].id
  const icon = join(__dirname, appIconFile(store.data.settings.icon))
  const welcome = mac && mode === 'browser' && !store.data.onboarded
  const window = desktopFrame(
    {
      ...(cursor
        ? littleBounds(db, cursor, !options.url)
        : welcome
          ? welcomeBounds()
          : (reopen?.frame ?? bounds(options))),
      type: mac && little && appKit ? 'panel' : undefined,
      enableLargerThanScreen: welcome,
      minWidth: settings
        ? Math.min(684, screen.getPrimaryDisplay().workArea.width)
        : little
          ? littleMinimum.width
          : 590,
      minHeight: settings ? 490 : little ? littleMinimum.height : 360,
      resizable: !settings && !(little && !options.url),
      minimizable: !settings,
      maximizable: !settings,
      title: settings ? 'Arc Settings' : little ? 'Little Arc' : 'Arc Rebuilt',
      show: false,
      frame: mac,
      titleBarStyle: mac ? 'hidden' : undefined,
      trafficLightPosition: mac
        ? settings
          ? { x: 8, y: 8 }
          : little
            ? { x: 14, y: 15 }
            : browserLightPosition()
        : undefined,
      fullscreenable: !settings && !(mac && little && appKit),
      autoHideMenuBar: true,
      hasShadow: true,
      roundedCorners: true,
      vibrancy: mac ? 'under-window' : undefined,
      visualEffectState: mac ? 'active' : undefined,
      ...(existsSync(icon) ? { icon } : {}),
      backgroundColor: mac ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#24252e' : '#e5e5e8',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        webviewTag: !settings && !nativeMode(mode),
        disableHtmlFullscreenWindowResize: mac,
        nodeIntegration: false,
        preload: join(__dirname, 'shell.cjs'),
        webSecurity: true,
        spellcheck: false,
      },
    },
    nativeMode(mode),
  )
  if (welcome || (mac && little)) window.setWindowButtonVisibility(false)
  const id = window.webContents.id
  // A tab with no Back or Forward entries and no scroll offset needs
  // no stored navigation stack. Its first load on relaunch is still a
  // reload. Keep only the IDs of the panes this window is restoring.
  const selectedAtLaunch =
    atLaunch &&
    mode === 'browser' &&
    prefs.restoreTabs &&
    (reopen ? reopen.active : store.data.spaces.find((s) => s.id === spaceId)?.activeId)
  const restoredPages = selectedAtLaunch && tabById(store.data, selectedAtLaunch)?.pages
  const ctx: WindowContext = {
    window,
    library: db,
    store,
    shared: isPrivate ? store : workspace,
    openPageWindow: isPrivate || settings ? undefined : open,
    recentTabWindow: little ? (spaceId) => recentBrowser(spaceId) ?? recentBrowser() : undefined,
    options,
    inactive: reopen?.inactive,
    sharedTab: reopen?.sharedTab,
    restoredPages: restoredPages ? new Set(restoredPages.map((page) => page.id)) : undefined,
    littleAffinity,
    ready: false,
    queue: [],
    state: {
      layout,
      spaceId,
      selected: reopen?.selected,
      selectedPanes: reopen?.selectedPanes,
      protectedIds: reopen?.active ? [reopen.active] : [],
      little: little && options.url ? pageFor(options.url) : undefined,
    },
  }
  windows.set(id, ctx)
  if (separate) window.once('closed', watchSiteBlockExpiry(store))
  windowSession.track(ctx)
  if (little) observeLittle(ctx)
  if (mode === 'browser') observeWindowPicture(ctx)
  if (isPrivate) {
    const owner = recentBrowser()
    if (owner)
      db.put('directory-' + store.data.profiles[0].id, downloadsDirectory(owner, openingProfile))
  }
  if (!mac) window.setMenuBarVisibility(false)
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  window.webContents.on('will-redirect', (event) => event.preventDefault())
  if (!settings) allowGuests(ctx)
  observeFullScreen(ctx, () => syncViewMenu(ctx))
  window.on('swipe', (_, direction) => {
    if (direction !== 'left' && direction !== 'right') return
    const cursor = screen.getCursorScreenPoint()
    const bounds = window.getContentBounds()
    send(ctx, 'swipe', { direction, x: cursor.x - bounds.x, y: cursor.y - bounds.y })
  })
  window.on('always-on-top-changed', () => syncViewMenu(ctx))
  window.on('focus', () => {
    syncFocusChanged()
    ctx.lastFocus = performance.now()
    if (little) {
      // "Open in" follows the last regular window, without switching the
      // site out of the Profile it was opened in.
      const recent = recentBrowser()?.state.spaceId ?? ctx.state.spaceId
      ctx.littleTarget = littleSpace(
        store.data,
        recent,
        ctx.littleAffinity ? options.profileId : undefined,
      ).id
      send(ctx, 'littleTarget', ctx.littleTarget)
    }
    activateMenu(ctx)
    if (mode === 'browser') {
      lastBrowserId = id
      ctx.inactive = false
      ctx.sharedTab = false
    }
    send(ctx, 'focus', true)
  })
  window.on('blur', () => {
    activateMenu()
    syncFocusChanged()
    send(ctx, 'focus', false)
  })
  // A hidden webContents can submit its first (empty) document before the
  // workspace IPC reply reaches React. Wait for both compositor and chrome.
  let canShow = false
  let mounted = false
  let painted = false
  let fallback: NodeJS.Timeout | undefined
  const present = () => {
    if (!ctx.firstPaint || !canShow || !painted || window.isDestroyed()) return
    ctx.firstPaint = undefined
    clearTimeout(fallback)
    if (reopen?.stayOnTop && options.mode === 'browser') window.setAlwaysOnTop(true, 'floating')
    if (reopen?.maximized && !fullscreen) window.maximize()
    if (reopen?.inactive) window.showInactive()
    else if (cursor) openLittle(ctx, cursor)
    else window.show()
    if (little) updateLittleMenus(open)
    if (fullscreen) setBrowserFullScreen(ctx, true, false)
    else if (reopen?.minimized) window.minimize()
    // The light travels across the first visible frame, even on a Mac
    // where constructing and showing a restored window are far apart.
    if (atLaunch && !reopen?.minimized && store.data.onboarded && showLaunchShimmer(ctx))
      send(ctx, 'launchGlow', undefined)
  }
  // Linux can suspend the frame clock of a WebContentsView until
  // its BaseWindow is on screen. Give the compositor two normal frames
  // plus headroom once React has actually mounted. Keep the long
  // watchdog for a renderer which never reaches that point.
  const waitForFrame = () => {
    if (!canShow || !ctx.firstPaint || painted) return
    clearTimeout(fallback)
    fallback = setTimeout(() => ctx.firstPaint?.('painted'), mounted ? 80 : 4000)
    fallback.unref()
  }
  ctx.firstPaint = (stage) => {
    if (stage === 'mounted') {
      if (mounted) return
      mounted = true
      waitForFrame()
    } else {
      painted = true
      present()
    }
  }
  onFrameLoad(window, () => {
    canShow = true
    waitForFrame()
    present()
  })
  window.once('closed', () => clearTimeout(fallback))
  guardWindow(ctx)
  window.on('close', (event) => {
    if (event.defaultPrevented) return
    departing.add(ctx)
    beginFrameClose(window)
    if (mode === 'browser' && !browserFullScreen(ctx) && !window.isMinimized())
      library.put('bounds', window.getNormalBounds())
    if (mode === 'browser') {
      // WindowSession restores the actual window, including its listed
      // pins, on Quit. A replacement after an explicit close inherits the
      // disclosure state but has no open pages to list under a folder.
      const { peeked, ...defaults } = ctx.state.layout
      library.put('window-layout', defaults)
    }
    if (!isPrivate) store.flush()
    else cancelDownloads(ctx)
  })
  window.on('closed', () => {
    windows.delete(id)
    if (little) updateLittleMenus(open)
    syncFocusChanged()
    if (ctx.captureKeys) syncLittleShortcut()
    if (mode === 'browser') syncUpdateChecks()
    // This fires for the native traffic light, menu command, app quit and
    // timeouts alike. A page promoted to a regular window is still open.
    if (little && ctx.state.little && !ctx.promoted && documentURL(ctx.state.little.url)) {
      const page = ctx.state.little
      const [next, edits] = produceWithPatches(store.data, (data) => {
        const space = littleSpace(data, ctx.state.spaceId, options.profileId)
        archiveTab(data, tabFor(page), { spaceId: space.id, zone: 'today' }, 'little')
        data.archive[0].profileId = profileFor(data, space, options).id
      })
      const patches = archivePatches(store.data, next, edits)
      if (!store.commit(store.revision, patches)) {
        broadcast(store, 'patch', { revision: store.revision, patches })
        store.flush()
      }
    }
    if (isPrivate) setTimeout(() => db.close(), 1000)
  })
  void window.webContents.loadFile(join(__dirname, 'index.html'))
  return ctx
}

function applyAppearance(choice: Appearance) {
  // Chromium's color scheme is app-wide. Share this one preference
  // with separate window stores, with no tab or site data attached.
  const source = choice === 'light' || choice === 'dark' ? choice : 'system'
  if (nativeTheme.themeSource !== source) nativeTheme.themeSource = source
  const stores = new Set([workspace, ...[...windows.values()].map((c) => c.store)])
  for (const store of stores) {
    if (store.data.settings.appearance === choice) continue
    const [, patches] = produceWithPatches(store.data, (d) => {
      d.settings.appearance = choice
    })
    if (!store.commit(store.revision, patches))
      broadcast(store, 'patch', { revision: store.revision, patches })
  }
  for (const ctx of windows.values()) syncViewMenu(ctx)
}

if (!testing && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('open-file', (event, path) => {
    event.preventDefault()
    void externalFile(path)
  })
  app.on('open-url', (event, url) => {
    event.preventDefault()
    external(url)
  })
  // A web Handoff arrives here instead of open-url. Only the system's
  // webpage URL participates in routing. Ignore app-specific activity data.
  const browsingWeb = 'NSUserActivityTypeBrowsingWeb'
  app.on('will-continue-activity', (event, type) => {
    if (type === browsingWeb) event.preventDefault()
  })
  app.on('continue-activity', (event, type, _userInfo, details) => {
    if (type !== browsingWeb || typeof details?.webpageURL !== 'string') return
    const page = webURL(details.webpageURL)
    if (!page) return
    event.preventDefault()
    external(page.href)
  })
  app.on('second-instance', (_, args) => {
    const url = args.find((arg) => webURL(arg))
    if (url) external(url)
    else mainBrowser()
  })
  app.on('window-all-closed', () => {
    if (!mac || testing) app.quit()
  })
  app.on('activate', () => {
    if (!workspace) return
    const recent = recentBrowser()
    // A minimized NSWindow stays in the window list. A Dock click should
    // restore that session when nothing else is frontmost, without raising
    // a background browser over a visible window in a different Space.
    if (
      !recent ||
      ![...windows.values()].some(
        (ctx) => available(ctx) && ctx.window.isVisible() && !ctx.window.isMinimized(),
      )
    )
      mainBrowser()
  })
  app
    .whenReady()
    .then(() => {
      const fresh = createWorkspace()
      // Match the Links pane on a new installed Mac. Development builds
      // must not claim a running copy's system shortcut.
      fresh.settings.globalLittle = mac && app.isPackaged
      // Only a new workspace gets the Quit warning. Preserve saved choices,
      // including a previous “don’t ask again”. Scripted test workspaces
      // normally quit unattended as part of their teardown.
      fresh.settings.warnBeforeQuit = !testing || process.env.ARC_TEST_FIRST_LAUNCH === '1'
      workspace = new WorkspaceStore(home, fresh)
      workspace.onWriteError = (error) => {
        console.error('Failed to save the sidebar', error)
        broadcast(
          workspace,
          'toast',
          'Could not save the sidebar. Check available disk space. Arc will retry.',
        )
      }
      library = new LibraryDB(home)
      if (!workspace.recovered) {
        // Restore a published receipt immediately. Unpublished history can
        // be discarded in batches while the existing workspace opens.
        void recoverSwitch(home, workspace, library).catch(() => {
          console.warn('An interrupted Arc switch still needs cleanup.')
        })
      }
      app.once('will-quit', watchSiteBlockExpiry(workspace))
      app.once('will-quit', watchUnusedPermissions(workspace))
      powerMonitor.on('resume', () => {
        // setTimeout may have been suspended, but a Profile's deadline
        // is absolute. Include private workspaces without sharing decisions.
        const stores = new Set([workspace, ...Array.from(windows.values(), (ctx) => ctx.store)])
        for (const store of stores) store.onSiteBlockChange?.()
        reviewUnusedPermissions(workspace)
      })
      startResolver(library)
      windowSession = new WindowSession(
        library,
        workspace,
        () => windows.values(),
        () => lastBrowserId,
      )
      if (!workspace.recovered) library.pruneNavigation(workspace.data)
      startMediaProtocol()
      setExtensionOpener(open)
      startExtensionIcons()
      applyIcon(workspace.data.settings.icon)
      applyAppearance(workspace.data.settings.appearance)
      // Keep the updater independent of the focused renderer. AppKit can
      // still report Settings as key while its web contents are closing.
      const showUpdates = () =>
        checkForUpdates(workspace.data.settings.icon, (url) =>
          send(mainBrowser(undefined, 'tab'), 'link', { where: 'foreground', url }),
        )
      const updateMenu = () => {
        const keys = workspace.data.settings.shortcuts
        installMenu(mainBrowser, keys, showUpdates)
        refreshEssential(keys)
      }
      startSidebarSync(home, workspace)
      serveIPC(
        open,
        mainBrowser,
        updateMenu,
        registerLittle,
        littleKey.reserve,
        syncLittleShortcut,
        applyAppearance,
        showUpdates,
      )
      syncLittleShortcut()
      guardQuit(confirmQuit, () => {
        cancelDownloads()
        for (const ctx of windows.values()) beginFrameClose(ctx.window)
        windowSession.finish()
      })
      updateMenu()
      updateLittleMenus(open)
      installAppleEvents(open, !!testing)
      appKit?.scrollPhases((code, x, y, time, amount, id) => {
        if (code === 16 && amount !== undefined) {
          const active = focusedHost()
          const owner = active && windows.get(active.webContents.id)
          if (owner?.ready) scrollPhase(owner, Math.abs(amount) <= 1 ? amount : null)
          return
        }
        if (code === 13 || code === 14 || code === 15 || code === 20 || code === 21) {
          if (id) moveDocumentPanel(id, code, x ?? 0, y ?? 0, amount ?? 0)
          return
        }
        if (code === 11 || code === 12) {
          const owner = id && windows.get(id)
          if (
            owner &&
            owner.ready &&
            !owner.window.isDestroyed() &&
            owner.window.isFocused() &&
            x !== undefined &&
            y !== undefined &&
            time !== undefined &&
            amount
          ) {
            send(owner, 'sidebarInput', { type: code === 11 ? 'wheel' : 'button', x, y, time, amount })
          }
          return
        }
        if ((code >= 6 && code <= 10) || (code >= 17 && code <= 19)) {
          if (id) videoScroll(id, code, x, y, time, amount)
          return
        }
        const phase = (['begin', 'end', 'cancel', 'momentum', 'stop'] as const)[code - 1]
        const active = focusedHost()
        const owner = active && windows.get(active.webContents.id)
        if (phase && owner?.ready) scrollPhase(owner, phase)
      })
      observeAppearance((value) => {
        for (const ctx of windows.values()) send(ctx, 'appearance', value)
      })
      if (process.platform === 'darwin') {
        // Recheck on activation and while the browser stays in front. Stop
        // existing fetches before notifying any renderer of a restriction.
        let previous = maxDisabledByPolicy()
        const refresh = () => {
          const disabled = maxDisabledByPolicy()
          if (previous === disabled) return
          previous = disabled
          for (const ctx of windows.values()) {
            if (disabled) {
              stopPreview(ctx)
              stopInstant(ctx)
            }
            send(ctx, 'maxDisabledByPolicy', disabled)
          }
        }
        app.on('browser-window-focus', refresh)
        const timer = setInterval(refresh, 10000)
        timer.unref()
        app.once('will-quit', () => clearInterval(timer))
      }
      app.setAboutPanelOptions({
        applicationName: 'Arc Rebuilt',
        applicationVersion: app.getVersion(),
        copyright: 'Independent recreation. Not affiliated with The Browser Company.',
        version: 'Chromium ' + process.versions.chrome,
      })
      const arg = process.argv.find((s) => webURL(s))
      if (arg) pending.push(arg)
      const primary = screen.getPrimaryDisplay()
      const displays = [primary, ...screen.getAllDisplays().filter((d) => d.id !== primary.id)]
      const previous = windowSession.previous(displays.map((d) => d.workArea))
      if (previous.length) {
        for (const frame of previous) open({ mode: 'browser', spaceId: frame.spaceId }, frame, true)
      } else if (!pending.length && !pendingFiles.length) open({ mode: 'browser' }, undefined, true)
      pending.splice(0).forEach(external)
      pendingFiles.splice(0).forEach((path) => void externalFile(path))
      app.on('will-quit', () => {
        stopCommandScopes()
        globalShortcut.unregisterAll()
        workspace.flush()
        flushExtensionMenus()
        library.close()
      })
    })
    .catch((error) => {
      console.error(error)
      app.exit(1)
    })
}
