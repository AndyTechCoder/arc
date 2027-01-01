import { authorizeDiscard } from './extensionDiscard'
import { cookieCounts, siteInventory, siteUsage } from './siteUsage'
import { permissionOrigins } from '../shared/siteInventory'
import { searchOffers, reviewSearchOffer } from './searchDiscovery'
import { fetchSuggestions } from './searchSuggestions'
import { askApplication } from './browserQuestions'
import { syncCommandScopes } from './extensionScope'
import { openTypedLink } from './appLinks'
import { cancelSignIn } from './signInSheet'
import { appIconFile, appIcons } from '../shared/appIcons'
import { answerPermission } from './permissionPrompts'
import { filterStorage, switchFilters } from './filters'
import { appearance } from './appearance'
import { closingControls } from './desktopFrame'
import { isLibraryPage } from '../shared/libraryPages'
import { libraryMedia } from './libraryMedia'
import { syncRequest } from './sync/service'
import { browserFullScreen, setBrowserFullScreen } from './fullscreen'
import { maxDisabledByPolicy } from './maxPolicy'
import { instantLinks, stopInstant } from './instantLinks'
import { hoverSummary, stopPreview, copyPreview } from './hoverSummary'
import { suggestPin, suggestTopics } from './localModel'
import { cancelTabRequest } from './extensionWindows'
import { controlExtensionPanel, panelController, selectPanel } from './extensionPanels'
import { extensionMenu } from './extensionMenu'
import { downloadMenu } from './downloadMenu'
import { reconnectDownloads } from './reconnectDownloads'
import { libraryDownloadIcon, previewDownload } from './previewDownload'
import { httpWarning } from './secureConnection'
import { failedCertificate } from './failedCertificate'
import { groupLayoutChanged } from './extensionGroupIndex'
import { extensionMembershipChanged, extensionSelectionChanged } from './extensionTabs'
import { commandPages, manageBookmarks, switchBookmarkSites } from './bookmarkManager'
import { bookmarkPNG } from '../shared/bookmarks'
import { cancelHistoryImport, chooseHistory, importHistory, stopHistoryWrites } from './historyImport'
import { launches } from './guestInfo'
import { recordVisitPosition } from './visitReferrer'
import { liveKinds } from './navigationKinds'
import { importArchive, cancelArchiveImport } from './archiveImport'
import { importChoices, cancelChoiceImport } from './commandImport'
import { importSettings, cancelSettings } from './preferenceImport'
import { packSource, savePackage } from './packDialog'
import { graphicsControls } from './graphics'
import { cookieControls } from './thirdPartyCookies'
import { secureDNS } from './resolver'
import { showAbout } from './about'
import { availableSite, fixedShortcut, offersSuggestions, suggestionText } from '../shared/search'
import { activeSiteChoices, pauseBusyTabs, refreshActiveSites } from './backgroundCPU'
import { fontFamilies } from './pageFonts'
import { browserInfo } from './browserInfo'
import { showEssential } from './essential'
import { openManager, openSettingsManager, closeManager } from './savedDataWindow'
import { actOnBuild, noticeFor, syncUpdateChecks } from './updateNotices'
import { buildVersion } from './updates'
import { scriptReply } from './scripting/requests'
import { linkImage } from './paint'
import { quietDownloadProfiles } from './extensionDownloadUI'
import { sampleToolbar } from './toolbarSample'
import { calendarPreview, mailPreview, recentPreview } from './appPreview'
import { liveCapture, captureViewport } from './liveCapture'
import { easelLink } from './easelLink'
import { easelPreview } from './easelPreview'
import { copyAnnotation, copyEaselItem, pasteAnnotation, pasteEaselItem } from './easelClipboard'
import { armCommandEdit } from './commandEditing'
import { answerSheet, checkSheetOwner, confirmProfileMove, shieldPages } from './sheets'
import { protectedTabs, confirmPages, confirmSidebarRestore, relaunchBrowser } from './unload'
import { feedback, appKit, browserLightPosition } from './appKit'
import { themePanel } from './themePanel'
import { boostPanel, floatingBoost } from './boostPanel'
import { sidebarImage, systemMasks } from './systemSymbols'
import { setGrip } from './windowDrag'
import { pointer, trackEdge } from './edge'
import { translationPack, translationStorage } from './translation'
import { pulls, pullDetails } from './pulls'
import { join } from 'node:path'
import {
  app,
  clipboard,
  ClipboardItem,
  nativeImage,
  ipcMain,
  ShareMenu,
  shell,
  systemPreferences,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron'
import { produceWithPatches } from 'immer'
import { resetBrowserSettings, resetSitePermissions } from '../shared/browsingData'
import type { ArcBridge, Requests, WindowOptions } from '../shared/bridge'
import { quoteHTML, quoteURL } from '../shared/quotes'
import { asAddress, webURL, searchOrigin } from '../shared/urls'
import { cardPrint } from '../shared/cardDesign'
import { siteVisits } from '../shared/siteHistory'
import { grantFiles, chooseDocument, documentLocation, revealDocument } from './localDocuments'
import { answerDevice, forgetDevices } from './deviceChooser'
import { deviceOrigin } from '../shared/devices'
import {
  extensionSize,
  extensions,
  siteRestrictions,
  profileSession,
  refreshSiteRequests,
  refreshLanguages,
  refreshSpelling,
  refreshPermissions,
} from './sessions'
import { spelling } from './spelling'
import { spellingSource, switchArc } from './arcSwitch/coordinator'
import { receipts } from './arcSwitch/receipts'
import { extensionViews } from './extensionViews'
import { openEasels } from './easelFiles'
import {
  easelPicture,
  capture,
  copyPortrait,
  importFile,
  mediaAction,
  saveFile,
  shareCapture,
  clearProfileMedia,
} from './files'
import {
  allowDisplayRequests,
  cast,
  chooseDisplay,
  shareSources,
  stopDisplay,
  switchDisplay,
} from './display'
import { showBlockedPopups } from './popups'
import {
  visibleGuest,
  prepareGuest,
  configureGuest,
  fetchIcon,
  operateGuest,
  guestIfOwned,
  ownedGuest,
} from './guests'
import {
  chooseDirectory,
  saveDialogFolder,
  controlDownload,
  profileDownloading,
  browsingCounts,
  forgetDownloads,
  downloadImages,
  recentFolder,
  downloadsDirectory,
  revertDownloadName,
} from './downloads'
import { installed } from './extensions'
import { extensionPrivacy } from './extensionPrivacy'
import { keywordInput } from './extensionOmnibox'
import { closeAllLittleWindows, hasLittleWindows } from './dockMenu'
import { nativeMenu, syncViewMenu, windowAction } from './menus'
import { muteTabs, resetPins } from './tabBatch'
import { promoteLittle, restoreLittle, focusRestoredLittle, transferTabs } from './standalone'
import { previewTransfer, confirmDrop } from './tabTransferTarget'
import { changeLittleProfile, openSidebarLittle } from './littleProfile'
import { showWelcome, hideWelcome } from './welcome'
import { forgetHistory } from './forgetHistory'
import { nativePage, nativeFind } from './nativePage'
import { canReclaim } from './ownership'
import { previews, sharedTabFrame } from './previews'
import { taskRequest, openTaskManager } from './taskWindow'
import { broadcast, send, windows, type WindowContext } from './windows'

type Handlers = {
  [K in keyof Requests]: (
    ctx: WindowContext,
    args: Requests[K][0],
  ) => Requests[K][1] | Promise<Requests[K][1]>
}

function activeRegularProfile(ctx: WindowContext, profileId: string) {
  return (
    !ctx.window.isDestroyed() &&
    (ctx.options.mode === 'browser' || ctx.options.mode === 'blank') &&
    ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)?.profileId === profileId &&
    ctx.shared.data.profiles.some((p) => p.id === profileId)
  )
}

function activeCommandProfile(ctx: WindowContext, profileId: string) {
  if (ctx.options.mode === 'little')
    return (
      !ctx.window.isDestroyed() &&
      profileId ===
        (ctx.options.profileId ??
          ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)?.profileId)
    )
  return activeRegularProfile(ctx, profileId)
}

// A hint carries only an AppKit change count. No automatic clipboard
// reads for previews, search suggestions or history.
const pasteOffers = new WeakMap<WindowContext, number>()
const opaqueWindows = new WeakSet<WindowContext>()
function pasteWindow(ctx: WindowContext) {
  return (
    ctx.options.mode === 'browser' &&
    ctx.store.data.settings.offerPasteAndGo === true &&
    !ctx.window.isDestroyed() &&
    ctx.window.isFocused()
  )
}

function backups(ctx: WindowContext) {
  const copies = ctx.store.backups
  if (ctx.options.mode !== 'browser' || !copies)
    throw Error('Open a regular browser window to manage backups.')
  return copies
}

function trustedContext(event: IpcMainEvent | IpcMainInvokeEvent) {
  if (closingControls(event.sender) || event.sender.isDestroyed()) return
  const ctx = windows.get(event.sender.id)
  if (!ctx || ctx.window.isDestroyed() || ctx.window.webContents !== event.sender) return
  const frame = event.senderFrame
  return frame && !frame.detached && frame === event.sender.mainFrame ? ctx : undefined
}

export function applyIcon(index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= appIcons.length) return
  const file = join(__dirname, appIconFile(index))
  if (process.platform === 'darwin') {
    app.dock?.setIcon(file)
    // Only the installed app owns this defaults domain. Development and
    // test copies keep their icon inside the current Electron process.
    if (app.isPackaged) {
      try {
        systemPreferences.setUserDefault('DockIconChoice', 'integer', index)
        systemPreferences.postNotification('com.andytechcoder.arc-rebuilt.dockIconChanged', {}, true)
      } catch (error) {
        console.warn('Could not update the inactive Dock tile.', error)
      }
    }
  } else for (const c of windows.values()) c.window.setIcon(file)
}

export function serveIPC(
  open: (options: WindowOptions, reopen?: import('./windowSession').Reopening) => WindowContext,
  main: (spaceId?: string, incoming?: 'tab') => WindowContext,
  updateMenu: () => void,
  registerLittle: (value: boolean) => boolean,
  reserveLittle: import('./littleShortcut').ReserveLittle,
  syncLittleShortcut: () => void,
  applyAppearance: (value: import('../shared/types').Appearance) => void,
  showUpdates: () => void,
) {
  allowDisplayRequests()
  const tabDestination = (spaceId?: string) => main(spaceId, 'tab')
  const suggestions = new WeakMap<WindowContext, AbortController>()
  const handlers: Handlers = {
    spelling: (ctx, action) => spelling(ctx, action, spellingSource),
    switchBookmarkSites,
    extensionSwitchSource: (ctx, { id, profileId }) => {
      if (ctx.options.mode !== 'browser' || ctx.shared !== ctx.store || !/^[a-p]{32}$/.test(id)) return
      // Only a local receipt can connect a missing package to the switch.
      // Looking up a details page must never start a package download.
      for (const report of receipts(ctx.library, ctx.store.data)) {
        const extension = report.profiles
          .find((p) => p.id === profileId)
          ?.extensions.find((e) => e.id === id)
        if (extension) return { ticket: report.id, name: extension.name }
      }
      return undefined
    },
    switchArc: (ctx, action) =>
      switchArc(
        ctx,
        action,
        () => {
          syncUpdateChecks()
          applyAppearance(ctx.store.data.settings.appearance)
          applyIcon(ctx.store.data.settings.icon)
          updateMenu()
        },
        open,
        reserveLittle,
      ),
    sidebarSync: syncRequest,
    sheetAnswer: answerSheet,
    sidebarBackups: (ctx) => backups(ctx).list(),
    saveSidebar: (ctx) => backups(ctx).save(ctx.store.data, 'manual')!,
    previewSidebar: (ctx, id) => backups(ctx).preview(id, ctx.store.data),
    removeBackup: (ctx, id) => backups(ctx).remove(id),
    restoreSidebar: async (ctx, id) => {
      backups(ctx)
      const { store, window } = ctx
      const revision = store.revision
      if (
        !window.isFocused() ||
        !(await confirmSidebarRestore(ctx)) ||
        window.isDestroyed() ||
        !window.isFocused()
      )
        return false
      const next = store.restore(id, revision)
      for (const win of windows.values()) {
        if (win.store === store) send(win, 'sidebarRestored', { ...next, owner: win === ctx })
      }
      return true
    },
    pulls,
    pullDetails,
    scriptReply,
    openManager: (ctx, input) => openManager(ctx, input),
    openSettingsManager,
    buildAction: actOnBuild,
    // Wait for the renderer to install its listeners. A setImmediate
    // after bootstrap can beat delivery of the bootstrap reply over IPC.
    listening: (ctx) => {
      if (ctx.ready) return
      ctx.ready = true
      for (const deliver of ctx.queue.splice(0)) deliver()
      if (ctx.options.mode === 'browser') setImmediate(syncUpdateChecks)
    },
    browserInfo,
    fontFamilies,
    sidebarSymbol: (_ctx, icon) => sidebarImage(icon)?.toDataURL(),
    activeSiteChoices,
    pauseBusyTabs,
    bootstrap: (ctx) => {
      const libraryPage =
        ctx.options.mode === 'browser' && ctx.library.get<unknown>('library-page', null)
      return {
        initialLibrary: isLibraryPage(libraryPage) ? libraryPage : undefined,
        ...ctx.store.snapshot(),
        options: ctx.options,
        restoredPageId: ctx.restoredLittle?.pageId,
        restoredMuted: ctx.restoredLittle?.muted,
        initialChildId: ctx.initialChildId,
        layout: ctx.state.layout,
        selected: ctx.state.selected,
        selectedPanes: ctx.state.selectedPanes,
        inactive: ctx.inactive,
        buildNotice: noticeFor(ctx),
        sharedTab: ctx.sharedTab,
        windowId: ctx.window.id,
        platform: process.platform,
        version: app.getVersion(),
        chromium: process.versions.chrome,
        maxDisabledByPolicy: maxDisabledByPolicy(),
        systemMasks: systemMasks(),
        floatingBoost,
        ...appearance(),
        recovered: ctx.store.recovered,
        downloads: ctx.library.downloads(),
        quietDownloadProfiles: quietDownloadProfiles(ctx.library),
        firstDay: ctx.options.mode === 'settings' ? ctx.library.firstDay : undefined,
        hasCardPrint: ctx.options.mode === 'settings' && ctx.library.hasMemberPrint(),
        hasLittleWindows: hasLittleWindows(),
        defaultBrowser: app.isDefaultProtocolClient('https'),
      }
    },
    feedback,
    themePanel,
    boostPanel,
    grip: (ctx, { id, area }) => setGrip(ownedGuest(ctx, id), area),
    windowState: (ctx, state) => {
      if (ctx.options.mode === 'settings') return
      const previous = ctx.state.highlighted
      ctx.state = state
      extensionSelectionChanged(ctx, previous)
      groupLayoutChanged(ctx)
      selectPanel(ctx)
      checkSheetOwner(ctx)
      syncViewMenu(ctx)
      ctx.windowChanged?.()
    },
    shieldPages(ctx, active) {
      shieldPages(ctx, active)
      const id = typeof active === 'object' && active ? active.editGuest : undefined
      return armCommandEdit(ctx, id ? guestIfOwned(ctx, id) : undefined)
    },
    confirmPages,
    confirmProfileMove,
    rememberLibrary: (ctx, page) => {
      if (ctx.options.mode === 'browser' && ctx.store === ctx.shared && isLibraryPage(page))
        ctx.library.put('library-page', page)
    },
    archivedAutomatically: (ctx, id) => {
      // Only a freshly committed automatic archive can show this once.
      // Keep the flag on this device, outside shared sidebar backups.
      const key = 'auto-archive-education'
      if (ctx.options.mode !== 'browser' || ctx.store !== ctx.shared || ctx.library.get(key, false))
        return
      const { archive, profiles } = ctx.store.data
      const entry = archive[0]
      if (entry?.reason !== 'auto' || entry.id !== id) return
      const profile = profiles.find((p) => p.id === entry.profileId)
      if (!profile?.archiveHours) return
      const target = [...windows.values()]
        .filter(
          (win) =>
            win.options.mode === 'browser' && win.store === ctx.store && !win.window.isDestroyed(),
        )
        .sort((a, b) => (b.lastFocus ?? 0) - (a.lastFocus ?? 0))[0]
      if (!target) return
      ctx.library.put(key, true)
      send(target, 'archiveEducation', { profileId: profile.id, hours: profile.archiveHours })
    },
    protectedTabs: (ctx, scope) => [...protectedTabs(ctx, scope)],
    window: async (ctx, op) => {
      const win = ctx.window
      switch (op) {
        case 'activateDrop':
          // Only the shell sends this, after accepting an address on
          // an empty content card. A drop into a page never activates us.
          if (win.isVisible() && !win.isFocused()) {
            win.show()
            win.focus()
          }
          break
        case 'stayOnTop':
          win.setAlwaysOnTop(!win.isAlwaysOnTop(), 'floating')
          syncViewMenu(ctx)
          break
        case 'copyInfo':
          await clipboard.writeText(
            [
              app.getName() + ' ' + buildVersion() + ' (' + process.arch + ')',
              'Chromium ' + process.versions.chrome,
              'Electron ' + process.versions.electron,
              (process.platform === 'darwin' ? 'macOS' : process.platform) +
                ' ' +
                process.getSystemVersion(),
            ].join('\n'),
          )
          send(ctx, 'toast', 'Copied Arc Info')
          break
        case 'revealData': {
          const error = await shell.openPath(app.getPath('userData'))
          if (error) send(ctx, 'toast', 'Could not open the Arc data folder.')
          break
        }
        case 'close':
          if (ctx.dismissLittleSearch) ctx.dismissLittleSearch()
          else win.close()
          break
        case 'applyGraphicsControls': {
          const state = graphicsControls(ctx)
          if (win.isFocused() && !state.managed && state.enabled !== state.active) relaunchBrowser()
          break
        }
        case 'applyCookieControls': {
          const state = cookieControls(ctx)
          if (win.isFocused() && !state.managed && state.blocked !== state.active) relaunchBrowser()
          break
        }
        case 'closeLittle':
          closeAllLittleWindows()
          break
        case 'quit':
          app.quit()
          break
        case 'hideArc':
        case 'hideOthers':
        case 'pasteMatch':
          windowAction(ctx, op)
          break
        case 'minimize':
          win.minimize()
          break
        case 'maximize':
          if (win.isMaximized()) win.unmaximize()
          else win.maximize()
          break
        case 'fullscreen':
          setBrowserFullScreen(ctx, !browserFullScreen(ctx))
          break
        case 'exitFullscreen':
          setBrowserFullScreen(ctx, false)
          break
        case 'hide':
          win.hide()
          break
        case 'about':
          showAbout(win, ctx.store.data.settings.icon, (page) => {
            // Access to licensing doesn't require finishing setup. Keep the
            // introduction and its temporary state intact in that case.
            if (!ctx.shared.data.onboarded) {
              open({
                mode: 'blank',
                url: page === 'project' ? 'https://www.chromium.org/' : 'arc://' + page,
              })
              return
            }
            const target =
              !win.isDestroyed() && ctx.options.mode !== 'settings' && ctx.options.mode !== 'little'
                ? ctx
                : tabDestination()
            target.window.show()
            target.window.focus()
            send(target, 'aboutLink', page)
          })
          break
        case 'checkUpdates':
          showUpdates()
          break
        case 'defaultBrowser':
          if (app.isPackaged) {
            app.setAsDefaultProtocolClient('https')
            app.setAsDefaultProtocolClient('http')
          } else {
            void askApplication(win, {
              message: 'Install the packaged app to set it as your default browser.',
            })
          }
          break
      }
    },
    firstPaint: (ctx, stage) => ctx.firstPaint?.(stage),
    endDim: (ctx) => {
      hideWelcome(ctx.window)
    },
    windowMaterial: (ctx, needed) => {
      if (
        process.platform !== 'darwin' ||
        ctx.options.mode === 'settings' ||
        ctx.options.mode === 'little' ||
        typeof needed !== 'boolean' ||
        ctx.window.isDestroyed() ||
        closingControls(ctx.window.webContents)
      )
        return
      // Browser windows start with under-window vibrancy. A translucent
      // frame, including a blend, needs it back before the next paint.
      const enabled = !opaqueWindows.has(ctx)
      if (needed === enabled) return
      ctx.window.setVibrancy(needed ? 'under-window' : null)
      if (needed) opaqueWindows.delete(ctx)
      else opaqueWindows.add(ctx)
    },
    trafficLights: (ctx, { visible, lightInk, intro, library }) => {
      if (process.platform === 'darwin') {
        const { window: win, options } = ctx
        if (options.mode === 'browser' && intro && ctx.store.data.settings.animations) showWelcome(win)
        else hideWelcome(win)
        const shown = visible && !intro
        win.setWindowButtonVisibility(shown)
        // Revealing the standard buttons can make AppKit lay out the
        // native title bar again, resetting their centers to (16,16).
        // Apply the sidebar margin after the hidden-state transition.
        if (options.mode !== 'little' && options.mode !== 'settings') {
          if (shown) win.setWindowButtonPosition(browserLightPosition(library))
          appKit?.windowButtons(win.getNativeWindowHandle(), shown, lightInk, library)
        }
      }
    },
    setTitle: (ctx, title) => ctx.window.setTitle(title.slice(0, 256)),
    mainSpaces: (ctx) =>
      ctx.options.mode === 'blank'
        ? ctx.shared.data.spaces.map(({ name, id, icon }) => ({ name, id, icon }))
        : [],
    resetPins,
    muteTabs,
    tabDrag: previewTransfer,
    tabDrop: confirmDrop,
    transferTabs: (ctx, options) => transferTabs(ctx, options, open, tabDestination),
    essentialShortcuts: (ctx) =>
      showEssential(ctx, () => open({ mode: 'settings', section: 'Shortcuts' })),
    openWindow: (ctx, options) => {
      if (options.url && !webURL(options.url)) throw Error('Invalid address')
      if (ctx.options.mode === 'incognito' && options.mode !== 'settings') options.mode = 'incognito'
      if ((options.mode === 'incognito' || options.mode === 'blank') && !options.profileId)
        options.profileId =
          (ctx.options.mode === 'little' ? ctx.options.profileId : undefined) ??
          ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)?.profileId
      open(options)
    },
    promoteLittle: (ctx, options) => promoteLittle(ctx, options, tabDestination),
    restoreLittle: (ctx, id) => restoreLittle(ctx, id, open),
    focusRestoredLittle,
    littleProfile: changeLittleProfile,
    sidebarLittle: (ctx, pageId) => openSidebarLittle(ctx, pageId, open),
    command: (_ctx, { id }) => send(main(), 'command', id),
    popupMenu: (ctx, { id, point }) => {
      const guest = visibleGuest(ctx, id)
      return guest ? showBlockedPopups(ctx, guest, point) : null
    },
    menu: (ctx, { items, point }) => nativeMenu(ctx, items, point),
    pointer,
    sidebarArea: (ctx, box) => {
      if (
        !appKit ||
        ctx.window.isDestroyed() ||
        !['browser', 'blank', 'incognito'].includes(ctx.options.mode)
      )
        return false
      const { x, y, width, height } = box ?? { x: 0, y: 0, width: 0, height: 0 }
      if (![x, y, width, height].every(Number.isFinite)) return false
      return appKit.sidebarArea(
        ctx.window.getNativeWindowHandle(),
        ctx.window.webContents.id,
        x,
        y,
        width,
        height,
      )
    },
    trackEdge,
    share: (ctx, { url, point }) => {
      if (process.platform === 'darwin' && webURL(url))
        new ShareMenu({ urls: [url] }).popup({
          window: ctx.window,
          x: Math.round(point.x),
          y: Math.round(point.y),
        })
    },
    instantLinks,
    stopInstant,
    hoverSummary,
    stopPreview,
    copyPreview,
    suggestTopics,
    suggestPin,
    async translationOffers(ctx, profileId) {
      // A language pack can be large. Wait until previously approved
      // extensions have restored their restrictions before any automatic job.
      if (ctx.options.mode === 'incognito') return true
      const ses = profileSession(ctx, profileId)
      await installed(ses)
      return !extensionPrivacy(ses)?.restricted('translationServiceEnabled')
    },
    translationPack,
    async translationStorage(ctx, args) {
      const result = await translationStorage(ctx, args)
      if (args.clear)
        for (const other of windows.values())
          if (other.options.mode === 'browser') send(other, 'translationModelsCleared', undefined)
      return result
    },
    copyQuote: async (_, { address, title, text, image }) => {
      const url = quoteURL(address, text)
      if (!url || text.length > 8000 || image.length > 4_000_000)
        throw Error('This selection can’t be shared.')
      const picture = nativeImage.createFromDataURL(image)
      if (picture.isEmpty()) throw Error('Couldn’t create the quote image.')
      const markup = quoteHTML(text, title.slice(0, 500), url)
      await clipboard.write([
        new ClipboardItem({
          'text/plain': new Blob([url], { type: 'text/plain' }),
          'text/html': new Blob([markup], { type: 'text/html' }),
          'image/png': new Blob([new Uint8Array(picture.toPNG())], { type: 'image/png' }),
        }),
      ])
      return url
    },
    desktopPicture: async (ctx) => {
      if (!appKit || !ctx.shieldPages || !ctx.window.isFocused() || ctx.options.mode === 'settings')
        return
      return appKit.desktopPicture()
    },
    calendarPreview,
    mailPreview,
    recentPreview,
    toolbarColor: (ctx, { id, dark }) => {
      const guest = guestIfOwned(ctx, id)
      return guest ? sampleToolbar(guest, dark) : undefined
    },
    captureViewport: (ctx, id) => captureViewport(ownedGuest(ctx, id)),
    liveCapture,
    easelPreview,
    easelLink,
    copyAnnotation,
    pasteAnnotation,
    copyEaselItem,
    pasteEaselItem,
    pasteURLHint: async (ctx) => {
      if (!appKit || !pasteWindow(ctx)) return null
      const change = await appKit.pasteURLHint()
      if (change === null || !pasteWindow(ctx) || !appKit.pasteURLCurrent(change)) return null
      pasteOffers.set(ctx, change)
      return change
    },
    pasteURL: async (ctx, { change }) => {
      if (!appKit || !Number.isSafeInteger(change) || pasteOffers.get(ctx) !== change) return null
      pasteOffers.delete(ctx)
      if (!pasteWindow(ctx) || !appKit.pasteURLCurrent(change)) return null
      const text = await clipboard.readText()
      if (!pasteWindow(ctx) || !appKit.pasteURLCurrent(change)) return null
      const url = asAddress(text)
      return url && webURL(url) ? url : null
    },
    clipboard: async (_, { text, link }) => {
      if (text !== undefined) {
        // Copy URL offers the same address to plain text fields and to
        // Mac apps that expect an NSURL. Never add a tab title, file
        // reference, or arbitrary format supplied by the renderer.
        if (
          link === true &&
          process.platform === 'darwin' &&
          typeof text === 'string' &&
          webURL(text)?.href === text
        ) {
          await clipboard.write([
            new ClipboardItem({
              'text/plain': text,
              'electron application/bookmark': { title: text, url: text },
            }),
          ])
        } else await clipboard.writeText(text)
        return text
      }
      return clipboard.readText()
    },
    openTypedLink,
    cookieControls,
    graphicsControls,
    secureDNS,
    permissionIcon: (ctx, { profileId, origin }) => {
      if (ctx.options.mode !== 'browser') return
      const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
      const site = profile?.sites[origin]
      if (
        !site?.permissionChanges &&
        !site?.removedPermissions &&
        !site?.permissions &&
        !site?.handlers?.length &&
        site?.zoom === undefined
      )
        return
      return ctx.library.originIcon(profileId, origin)
    },
    siteSearchIcon: (ctx, { profileId, template }) => ctx.library.siteSearchIcon(profileId, template),
    siteSearchHistory: async (ctx, { profileId, id, template }) => {
      if (ctx.options.mode === 'incognito') return []
      const available = () => {
        const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
        return profile && availableSite(profile, id, template)
      }
      if (!available()) return []
      const keywordOrigin = searchOrigin(template)
      if (!keywordOrigin) return []
      const rows = await ctx.library.search(ctx.window.id, { profileId, keywordOrigin })
      return available() ? siteVisits(template, rows) : []
    },
    commandSites: async (ctx, profileId) => {
      if (!activeCommandProfile(ctx, profileId)) return []
      const urls = await ctx.library.commandSites(profileId)
      return activeCommandProfile(ctx, profileId) ? urls : []
    },
    commandMemory: async (ctx, { profileId, query }) => {
      const memory = ctx.library.commandMemory(profileId, query)
      if (!activeCommandProfile(ctx, profileId)) return memory
      const device = await ctx.library.commandDevice(profileId, query)
      return device && activeCommandProfile(ctx, profileId) ? { ...memory, device } : memory
    },
    recordPick: (ctx, { profileId, query, choice }) => ctx.library.recordPick(profileId, query, choice),
    commandPages,
    bookmarks: manageBookmarks,
    readingList: (ctx, { profileId, op }) => {
      if (!activeRegularProfile(ctx, profileId))
        throw Error('Return to this Profile to use its Reading List.')
      const library = ctx.library
      const model = library.readingList
      model.changed ??= (owner, revision) => {
        for (const window of windows.values()) {
          if (window.library === library && activeRegularProfile(window, owner))
            send(window, 'readingListChanged', { profileId: owner, revision })
        }
      }
      const result = model.panel(profileId, op)
      if (typeof result !== 'string') {
        const missing = result.entries.filter((item) => !item.icon).map((item) => item.url)
        if (missing.length) {
          const saved = library.historyIcons(profileId, missing)
          for (const row of result.entries) {
            const icon = saved.get(row.url)
            if (!row.icon && bookmarkPNG(icon)) row.icon = icon
          }
        }
      }
      return result
    },
    visits: (ctx, query) => ctx.library.visits.list(query),
    searchOffers,
    reviewSearchOffer,
    forgetVisits: (ctx, { profileId, rows, searchesOnly }) =>
      forgetHistory(ctx, profileId, { rows, searchesOnly }),
    history: (ctx, { profileId, query, limit, offset, ranked }) =>
      ctx.library.search(ctx.window.id, { profileId, query, limit, offset, ranked }),
    visit: (ctx, arg) => {
      const now = Date.now()
      const guest = arg.count && arg.guestId ? guestIfOwned(ctx, arg.guestId) : undefined
      const matching = guest && launches.get(guest)?.profileId === arg.profileId
      const referral = matching
        ? recordVisitPosition(guest, arg.profileId, arg.page.url, now)
        : undefined
      // Explicit Command Bar visits already carry their redirect credit,
      // including same-site HTTP upgrades. Fill in page-driven visits only.
      const pageVisit =
        matching && !arg.transition && guest.getURL() === arg.page.url
          ? liveKinds.get(guest)?.visit(arg.page.url)
          : undefined
      ctx.library.visit(
        arg.profileId,
        arg.page,
        arg.count,
        now,
        arg.transition ?? pageVisit?.transition,
        arg.failed,
        arg.attribution ?? pageVisit?.attribution,
        referral,
      )
      broadcast(ctx.store, 'visitRecorded', arg.profileId)
    },
    forget: (ctx, { profileId, url }) => forgetHistory(ctx, profileId, { url }),
    siteUsage: (ctx, { profileId, origin }) => {
      const site = webURL(origin)
      if (ctx.options.mode !== 'browser' || !site || site.origin !== origin)
        throw Error('Invalid site origin')
      return siteUsage(profileSession(ctx, profileId), site)
    },
    siteCounts: (ctx, profileId) => {
      if (ctx.options.mode !== 'browser') throw Error('Open Settings in a regular window.')
      return cookieCounts(profileSession(ctx, profileId))
    },
    siteInventory: (ctx, profileId) => {
      if (ctx.options.mode !== 'browser') throw Error('Open Settings in a regular window.')
      const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
      if (!profile) throw Error('Unknown Profile')
      return siteInventory(
        profileSession(ctx, profileId),
        ctx.library.siteActivity(profileId),
        permissionOrigins(profile),
      )
    },
    browsingCounts: async (ctx, { profileId, since }) => {
      if (!Number.isSafeInteger(since) || since < 0) throw Error('Invalid time range')
      const ses = profileSession(ctx, profileId)
      return {
        ...browsingCounts(ctx, profileId, since),
        cache: await ses.getCacheSize().catch(() => undefined),
      }
    },
    resetProfileSettings: async (ctx, { profileId, disable, siteData }) => {
      if (ctx.options.mode !== 'browser' || typeof siteData !== 'boolean')
        throw Error('Open Settings in a regular window.')
      const ses = profileSession(ctx, profileId)
      const store = ctx.store
      if (disable !== undefined) {
        // Disable precisely the extensions that were reviewed, including
        // their normal update cancellation and restart persistence.
        if (!Array.isArray(disable)) throw Error('Review your extensions first.')
        const items = await extensions(ctx, { profileId, op: 'list' })
        const expected = new Set(disable)
        if (
          disable.length !== items.length ||
          expected.size !== items.length ||
          items.some((item) => !expected.has(item.id))
        )
          throw Error('The active extensions changed. Review them and try again.')
        for (const item of items) await extensions(ctx, { profileId, id: item.id, op: 'disable' })
      }
      const [, patches] = produceWithPatches(store.data, (data) => {
        const profile = data.profiles.find((p) => p.id === profileId)
        if (!profile) throw Error('Profile no longer available.')
        resetBrowserSettings(profile)
      })
      if (patches.length) {
        if (store.commit(store.revision, patches)) throw Error('Could not restore the Profile defaults.')
        broadcast(store, 'patch', { revision: store.revision, patches })
      }
      forgetDevices(ses)
      refreshPermissions(ctx)
      if (siteData) await handlers.clear(ctx, { profileId, kinds: ['cookies', 'cache'] })
    },
    clear: async (ctx, { profileId, kinds, since = 0, origin }) => {
      if (!Number.isSafeInteger(since) || since < 0 || !Array.isArray(kinds))
        throw Error('Invalid browsing data selection')
      if (
        origin !== undefined &&
        kinds.some((key) => key === 'history' || key === 'downloads' || key === 'permissions')
      )
        throw Error('Choose a Profile to delete browsing data.')
      if (!origin && (kinds.includes('siteStorage') || kinds.includes('cookiesOnly')))
        throw Error('Choose a site to delete its data.')
      if (origin !== undefined && (!webURL(origin) || webURL(origin)?.origin !== origin))
        throw Error('Invalid site origin')
      const ses = profileSession(ctx, profileId)
      if (kinds.includes('permissions')) {
        const { store } = ctx
        const [, patches] = produceWithPatches(store.data, (data) => {
          resetSitePermissions(data.profiles.find((profile) => profile.id === profileId)!)
        })
        if (patches.length) {
          if (store.commit(store.revision, patches)) throw Error('Unable to reset site permissions.')
          broadcast(store, 'patch', { revision: store.revision, patches })
        }
        forgetDevices(ses)
        refreshPermissions(ctx)
      }
      if (kinds.includes('history')) forgetHistory(ctx, profileId, { since })
      if (kinds.includes('downloads')) forgetDownloads(ctx, profileId, since)
      if (kinds.includes('cookies') || kinds.includes('siteStorage')) {
        cancelSignIn(ses, origin)
        // clearAuthCache affects an entire partition, never use it to
        // clear a single site or the developer's cookies-only selection.
        if (!origin) await ses.clearAuthCache()
        forgetDevices(ses, origin)
        await ses.clearStorageData({
          origin,
          storages: [
            // Multiple origins can share a host. Do not remove cookies
            // listed outside the selected rows, even on the same host.
            ...(kinds.includes('cookies') ? ['cookies' as const] : []),
            'localstorage',
            'indexdb',
            'serviceworkers',
            'cachestorage',
            'filesystem',
          ],
        })
      }
      // A developer's Clear Cookies action should leave other web data,
      // including locally saved drafts and service workers, intact.
      if (origin && kinds.includes('cookiesOnly'))
        await ses.clearStorageData({ origin, storages: ['cookies'] })
      if (kinds.includes('cache')) {
        if (origin)
          await ses.clearData({
            dataTypes: ['cache'],
            origins: [origin],
            originMatchingMode: 'origin-in-all-contexts',
          })
        else await ses.clearCache()
      }
    },
    previews,
    nativePage,
    canReclaim,
    sharedTabFrame,
    chooseDocument,
    revealDocument,
    documentLocation,
    authorizeDiscard,
    prepareGuest,
    cloneHistory: (ctx, { profileId, pages }) => {
      if (!ctx.store.data.profiles.some((p) => p.id === profileId)) return
      for (const { from, to } of pages) ctx.library.copyNavigation(profileId, from, to)
    },
    guest: operateGuest,
    httpWarning: (ctx, { id, url, code, proceed }) =>
      httpWarning(ownedGuest(ctx, id), url, code, proceed === true),
    failedCertificate: (ctx, { id, origin, reason }) =>
      failedCertificate(ownedGuest(ctx, id), origin, reason),
    cast,
    chooseDisplay,
    shareSources,
    stopDisplay,
    switchDisplay,
    cancelTabRequest,
    guestInfo: configureGuest,
    linkImage: (ctx, { id, rect }) => linkImage(ownedGuest(ctx, id), rect).catch(() => null),
    favicon: (ctx, { id, url }) => fetchIcon(ctx, id, url),
    suggestion: async (ctx, { profileId, query, engine }) => {
      const allowed = () => {
        const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
        if (
          !profile ||
          profile.engine !== engine ||
          !offersSuggestions(profile) ||
          !(profile.suggest ?? ctx.store.data.settings.suggest) ||
          !suggestionText(query) ||
          fixedShortcut(profile.searches, query.trim())
        )
          return false
        return activeCommandProfile(ctx, profileId)
      }
      if (!allowed()) return []
      suggestions.get(ctx)?.abort()
      const current = new AbortController()
      suggestions.set(ctx, current)
      try {
        const ses = profileSession(ctx, profileId)
        await installed(ses)
        const gate = extensionPrivacy(ses)?.searchSignal()
        if (current.signal.aborted || gate?.aborted || !allowed()) return []
        const signal = gate ? AbortSignal.any([current.signal, gate]) : current.signal
        const results = await fetchSuggestions(ses, engine, query, signal)
        return !signal.aborted && suggestions.get(ctx) === current && allowed() ? results : []
      } finally {
        if (suggestions.get(ctx) === current) suggestions.delete(ctx)
      }
    },
    downloadPage: (ctx, input) => {
      if (!input || !Array.isArray(input.profiles)) return { items: [] }
      const profiles = ctx.store.data.profiles
        .filter((p) => !input.profiles.length || input.profiles.includes(p.id))
        .map((p) => p.id)
      return ctx.library.downloadPage({ ...input, profiles })
    },
    downloadMenu,
    reconnectDownloads,
    download: (ctx, { id, op, trayOrder }) => controlDownload(ctx, id, op, { trayOrder }),
    revertDownloadName: (ctx, id) => revertDownloadName(ctx, id),
    recentFolder,
    downloadIcon: libraryDownloadIcon,
    previewDownload,
    downloadImages: (ctx, { profileId, ids, namesOnly }) =>
      downloadImages(ctx, profileId, ids, namesOnly),
    permission: answerPermission,
    deviceChoice: answerDevice,
    forgetDevices: (ctx, { origin, profileId }) => {
      if (origin && deviceOrigin(origin) === origin)
        forgetDevices(profileSession(ctx, profileId), origin)
    },
    import: importFile,
    importSettings: (ctx, data) => {
      const wasChecking = ctx.store.data.settings.autoCheckUpdates
      const count = importSettings(ctx, data, registerLittle)
      if (ctx.store.data.settings.autoCheckUpdates !== wasChecking) syncUpdateChecks()
      return count
    },
    cancelSettingsImport: cancelSettings,
    importChoices,
    cancelChoiceImport,
    importArchive(ctx, data) {
      const result = importArchive(ctx, data)
      if (result.added) syncViewMenu(ctx)
      return result
    },
    cancelArchiveImport,
    chooseHistory,
    importHistory,
    cancelHistoryImport,
    openEasels,
    easelPicture,
    saveFile,
    cardPrint: (ctx, input) => {
      if (ctx.options.mode !== 'settings') throw Error('Open Settings to manage your card.')
      if (input.op === 'get') {
        const image = ctx.library.get('member-print', null)
        return cardPrint(image) ? image : null
      }
      if (input.op !== 'set' || (input.image !== null && !cardPrint(input.image)))
        throw Error('Choose a valid card PNG.')
      ctx.library.saveMemberPrint(input.image)
      return null
    },
    capture,
    copyPortrait,
    shareCapture,
    media: mediaAction,
    libraryMedia,
    filterStorage,
    switchFilters,
    extensions,
    keywordInput: (ctx, args) => keywordInput(ctx, args, profileSession),
    siteRestrictions,
    extensionViews,
    extensionSize,
    extensionMenu,
    extensionPanel: (ctx, input) => {
      if (input.op === 'action' || input.op === 'open') {
        const { id, profileId, tabId } = input
        if (
          !['browser', 'blank'].includes(ctx.options.mode) ||
          !ctx.store.data.profiles.some((p) => p.id === profileId)
        )
          return false
        const panels = panelController(profileSession(ctx, profileId))
        return panels?.action(ctx, id, tabId, input.op === 'open') ?? false
      }
      return controlExtensionPanel(ctx, input)
    },
    packSource,
    packExtension: savePackage,
    tasks: taskRequest,
    showTasks: openTaskManager,
    captureKeys: (ctx, capture) => {
      if (ctx.options.mode === 'settings' || ctx.options.mode === 'browser') {
        ctx.captureKeys = capture
        ctx.window.webContents.setIgnoreMenuShortcuts(capture)
        syncLittleShortcut()
      }
    },
    globalLittle: (ctx, value) => ctx.options.mode === 'settings' && registerLittle(value),
    defaultBrowser: () => app.isDefaultProtocolClient('https'),
    systemAccessibility(ctx, target) {
      // These two Mac settings panes are fixed browser destinations.
      // No page-supplied URL or custom protocol is accepted here.
      if (process.platform !== 'darwin' || ctx.options.mode === 'settings') return
      if (target === 'captions')
        return shell.openExternal(
          'x-apple.systempreferences:com.apple.Accessibility-Settings.extension?Captioning',
        )
      if (target === 'trackpad')
        return shell.openExternal('x-apple.systempreferences:com.apple.Trackpad-Settings.extension')
      return
    },
    deleteProfile: async (ctx, id) => {
      const available = () =>
        ctx.options.mode === 'settings' &&
        ctx.store.data.profiles.some((p) => p.id === id) &&
        !ctx.store.data.spaces.some((s) => s.profileId === id) &&
        !profileDownloading(ctx, id) &&
        ![...windows.values()].some((w) => w.options.mode === 'blank' && w.options.profileId === id)
      if (!available()) return false
      const ses = profileSession(ctx, id)
      await installed(ses)
      if (!available()) return false
      const all = await extensions(ctx, { profileId: id, op: 'list', manager: true })
      for (const ext of all) await extensions(ctx, { profileId: id, op: 'remove', id: ext.id })
      forgetDevices(ses)
      cancelSignIn(ses)
      await ses.clearData()
      await ses.clearCache()
      stopHistoryWrites(ctx, id)
      closeManager(id)
      ctx.library.clearProfile(id)
      if (!available()) return false
      await clearProfileMedia(ctx, id)
      return available()
    },
    openDownloads: async (ctx, id) => {
      await shell.openPath(downloadsDirectory(ctx, id))
    },
    chooseDownloadPath: chooseDirectory,
    saveDialogFolder,
    downloadPath: (ctx, id) =>
      id === undefined ? app.getPath('downloads') : downloadsDirectory(ctx, id),
  }
  ipcMain.handle('arc:dropped-files', async (event, paths: string[], sidebarProfile?: string) => {
    const ctx = trustedContext(event)
    if (!ctx || !Array.isArray(paths) || ctx.options.mode === 'settings') return []
    return grantFiles(ctx, paths, sidebarProfile !== undefined, sidebarProfile)
  })
  ipcMain.handle('arc:request', (event, name: keyof Requests, arg: unknown) => {
    const ctx = trustedContext(event)
    if (!ctx) return
    if (!Object.hasOwn(handlers, name)) throw Error('Unknown request')
    return handlers[name](ctx, arg as never)
  })
  ipcMain.on('arc:findInPage', (event, req) => {
    try {
      const ctx = trustedContext(event)
      event.returnValue = ctx ? nativeFind(ctx, req) : -1
    } catch {
      event.returnValue = -1
    }
  })
  ipcMain.on('arc:commit', (event, ...args: Parameters<ArcBridge['commit']>) => {
    const [revision, patches, moved, folded] = args
    // A title, colour or visit update can be queued before the close
    // event and reach us after it. Always complete synchronous IPC, even
    // when there is no longer an authorized sender. Return no state.
    const ctx = trustedContext(event)
    if (!ctx) {
      event.returnValue = null
      return
    }
    const response = ctx.store.commit(revision, patches)
    event.returnValue = response
    if (!response) {
      broadcast(ctx.store, 'patch', { revision: ctx.store.revision, patches }, ctx)
      if (folded !== undefined) ctx.state.layout.foldedGroups = folded ?? undefined
      extensionMembershipChanged(ctx, patches, moved)
      if (folded !== undefined) groupLayoutChanged(ctx)
      const trackingEdits = new Set<number>()
      const languageEdits = new Set<number>()
      const spellingEdits = new Set<number>()
      for (const { path } of patches) {
        if (path[0] !== 'profiles' || typeof path[1] !== 'number') continue
        if (
          !path[2] ||
          path[2] === 'doNotTrack' ||
          path[2] === 'globalPrivacyControl' ||
          path[2] === 'rtcPolicy' ||
          path[2] === 'referrers' ||
          path[2] === 'hyperlinkAuditing'
        )
          trackingEdits.add(path[1])
        if (path[2] === 'webLanguages') languageEdits.add(path[1])
        if (path[2] === 'spellcheck') spellingEdits.add(path[1])
      }
      for (const index of trackingEdits) refreshSiteRequests(ctx, index)
      for (const index of languageEdits) refreshLanguages(ctx, index)
      for (const index of spellingEdits) refreshSpelling(ctx, index)
      if (patches.some((p) => p.path[0] === 'profiles' && (!p.path[2] || p.path[2] === 'activeSites')))
        refreshActiveSites(ctx)
      if (
        patches.some(
          (p) =>
            p.path[0] === 'profiles' &&
            [
              'sites',
              'blockedPermissions',
              'blockedSitePatterns',
              'timedSiteBlocks',
              'allowPopups',
              'blockProtocolHandlers',
            ].includes(String(p.path[2])),
        )
      )
        refreshPermissions(ctx)
      if (
        patches.some((p) => p.path[0] === 'settings' && (!p.path[1] || p.path[1] === 'autoCheckUpdates'))
      )
        syncUpdateChecks()
      if (
        patches.some(
          (p) =>
            p.path[0] === 'settings' &&
            (!p.path[1] || p.path[1] === 'shortcuts' || p.path[1] === 'globalLittle'),
        )
      )
        syncLittleShortcut()
      if (
        patches.some(
          (p) => p.path[0] === 'profiles' && (!p.path[2] || p.path[2] === 'extensionShortcuts'),
        )
      )
        syncCommandScopes()
      if (patches.some((p) => p.path[0] === 'settings' && p.path[1] === 'appearance'))
        applyAppearance(ctx.store.data.settings.appearance)
      if (
        patches.some(
          (p) =>
            (p.path[0] === 'settings' && p.path[1] === 'shortcuts') ||
            (p.path[0] === 'profiles' && p.path[2] === 'extensionShortcuts'),
        )
      )
        updateMenu()
      else if (patches.some((p) => ['spaces', 'profiles', 'archive'].includes(String(p.path[0]))))
        syncViewMenu(ctx)
      if (patches.some((p) => p.path[0] === 'settings' && p.path[1] === 'icon'))
        applyIcon(ctx.store.data.settings.icon)
      if (patches.some((p) => p.path[0] === 'settings' && p.path[1] === 'spellcheck')) {
        for (const index of ctx.store.data.profiles.keys()) refreshSpelling(ctx, index)
        syncViewMenu(ctx)
      }
    }
  })
}
