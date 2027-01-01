import { pullCreated } from './spaces/GitHubFolder'
import { runningDownload } from '../shared/downloads'
import { latestActivity } from '../shared/tabActivity'
import { visualBoost } from './browser/boost'
import { readArchive } from '../shared/archivePatches'
import { recentEntries } from '../shared/extensionSessions'
import { editExtensionSplit } from './browser/extensionSplits'
import { applyGroup } from '../shared/extensionGroups'
import { applyExtensionMove } from '../shared/extensionMove'
import { setGroupFolded } from '../shared/folderListing'
import { highlightedPages, extensionHighlight } from '../shared/extensionHighlight'
import { defaultZoom, setPageZoom } from '../shared/pageZoom'
import { requestedZoom } from '../shared/extensionZoom'
import { webURL } from '../shared/urls'
import { sidebarCommand } from '../shared/pageCommands'
import { watchSidebarDrops } from './sidebar/externalDrop'
import { watchPins } from './sidebar/renameOnPin'
import { runExtension } from './browser/site'
import { runScriptAction } from './browser/scripting'
import { createRoot } from 'react-dom/client'
import { localFile } from '../shared/localFile'
import type { Position } from '../shared/types'
import { exitShortcut, shortcutIndex, shortcutText } from '../shared/commands'
import { askClosePeek } from './browser/navigation'
import { protectedHere } from './browser/protectedTabs'
import { pagesToSleep } from '../shared/pageRetention'
import {
  activePage,
  autoArchive,
  restore,
  tabById,
  pageFor,
  findPage,
  locate,
  HOUR,
} from '../shared/workspace'
import { forgetTranslationModels, translateFromMenu } from './browser/translate'
import { shareQuote } from './browser/quote'
import { moveLinkPreview } from './browser/LinkPreview'
import { isSwitchFind } from './setup/switchFind'
import { forgetSearch } from './browser/FindBar'
import {
  pageById,
  present,
  dismiss,
  dismissBarOutside,
  selectInWindow,
  organize,
  hidePanel,
} from './store'
import { App } from './App'
import {
  acceptRestore,
  notifyError,
  acceptPatch,
  current,
  liveViews,
  followsSpace,
  pageMenuState,
  canCopyFromBar,
  get,
  init,
  isMac,
  request,
  subscribe,
  toast,
  showToast,
  update,
  wake,
  guestState,
} from './store'
import { closePanel, execute, finishSwitcher, handleKey } from './browser/actions'
import { nativeSwipe } from './browser/historySwipe'
import {
  closeChildPage,
  finishDownloadNavigation,
  closeTabs,
  separate,
  pin,
  focusTab,
  focusPlayerTab,
  openURL,
  handleLink,
  replaceExtensionPage,
  watchTabVisits,
} from './browser/navigation'
import './base.css'
import './sidebar/sidebar.css'
import './sidebar/dock.css'
import './sidebar/nowPlaying.css'
import './sidebar/preview.css'
import './browser/panes.css'
import './browser/networkError.css'
import './browser/little.css'
import './browser/hoverCard.css'
import './command/command.css'
import './setup/intro.css'
import './setup/switchArc.css'
import './tools/documents.css'
import './spaces/spaces.css'
import './library/library.css'
import './settings/settings.css'
import './settings/max.css'
import './settings/links.css'
import './settings/advanced.css'
import './settings/general.css'
import './settings/profiles.css'
import './settings/shortcuts.css'
import './browser/toolbar.css'
import './tools/capture.css'
import './tools/boost.css'
import './tools/boostShare.css'
import './tools/zap.css'
import './webui/settings.css'
import './webui/history.css'
import './webui/bookmarks.css'
import './webui/extensions.css'
import { observeBattery } from './browser/battery'
import { offerPerformanceReview } from './browser/PerformanceReview'
import { savingPower } from '../shared/battery'

function trackWindow() {
  let last: ReturnType<typeof get> | undefined
  let ids: string[] = []
  let previousCount = 0
  let previousPage: string | undefined
  let previousHighlights: string[] = []
  let menuSignature = ''
  function report() {
    const s = get()
    const previous = last
    last = s
    // Finishing setup makes this window restorable even when its visible
    // page, frame and sidebar selection have not changed.
    if (
      previous &&
      (s.panel?.kind === 'switcher') === (previous.panel?.kind === 'switcher') &&
      canCopyFromBar(s) === canCopyFromBar(previous) &&
      s.awake === previous.awake &&
      s.webUIHistory === previous.webUIHistory &&
      s.mediaFullscreen === previous.mediaFullscreen &&
      (!s.mediaFullscreen || s.edge === previous.edge) &&
      s.data.items === previous.data.items &&
      s.data.profiles === previous.data.profiles &&
      s.data.settings.devLocalhost === previous.data.settings.devLocalhost &&
      s.library === previous.library &&
      (!s.multi.length || s.data.spaces === previous.data.spaces) &&
      s.peek === previous.peek &&
      s.peekOwner === previous.peekOwner &&
      (!s.peek ||
        (s.data.settings.routes === previous.data.settings.routes &&
          s.data.spaces === previous.data.spaces)) &&
      s.data.settings.restoreTabs === previous.data.settings.restoreTabs &&
      s.data.onboarded === previous.data.onboarded &&
      s.selected === previous.selected &&
      s.selectedPanes === previous.selectedPanes &&
      s.multi === previous.multi &&
      s.sharing === previous.sharing &&
      s.parked === previous.parked &&
      s.spaceId === previous.spaceId &&
      s.layout === previous.layout &&
      s.little === previous.little
    )
      return
    const { page, tab } = current(s)
    const paneCount = tab?.pages.length ?? 0
    const highlighted = highlightedPages(s.data, page?.id, tab, s.multi)
    const menu = pageMenuState(s)
    const signature = JSON.stringify(menu)
    const active = [...protectedHere(s)]
    if (
      previous &&
      s.parked === previous.parked &&
      s.peekOwner === previous.peekOwner &&
      paneCount === previousCount &&
      page?.id === previousPage &&
      highlighted.length === previousHighlights.length &&
      highlighted.every((id, i) => previousHighlights[i] === id) &&
      menuSignature === signature &&
      s.data.settings.restoreTabs === previous.data.settings.restoreTabs &&
      s.data.onboarded === previous.data.onboarded &&
      s.selected === previous.selected &&
      s.selectedPanes === previous.selectedPanes &&
      s.spaceId === previous.spaceId &&
      s.layout === previous.layout &&
      s.little === previous.little &&
      ids.length === active.length &&
      ids.every((id, i) => id === active[i])
    )
      return
    ids = active
    previousCount = paneCount
    previousPage = page?.id
    previousHighlights = highlighted
    menuSignature = signature
    const owners = Object.entries(s.parked).map(([id, preview]) => [preview.id, id])
    if (s.peek && s.peekOwner) owners.push([s.peek.id, s.peekOwner])
    void request('windowState', {
      peekOwners: owners.length ? Object.fromEntries(owners) : undefined,
      menu,
      activePageId: page?.id,
      highlighted,
      paneCount,
      selected: s.options.mode === 'browser' ? s.selected : undefined,
      selectedPanes: s.options.mode === 'browser' ? s.selectedPanes : undefined,
      layout: s.layout,
      spaceId: s.spaceId,
      little: s.little,
      protectedIds: ids,
    })
  }
  report()
  subscribe(report)
}

async function maintain() {
  if (get().options.mode !== 'browser' || get().intro) return
  const protectedIds = new Set(await request('protectedTabs', undefined))
  for (const id of protectedHere()) protectedIds.add(id)
  const now = Date.now()
  const state = get()
  const idle = pagesToSleep(state.data, state.awake, protectedIds, now, savingPower(state))
  let archived: string | undefined
  update((s) => {
    if (autoArchive(s.data, now, protectedIds).length) archived = s.data.archive[0]?.id
    for (const id of idle) {
      const guest = s.awake[id]
      if (!guest || (guest.discardKey && !guest.hasDocument)) continue
      // An unopened import, a closed pin and a page being shown in another
      // window haven't been unloaded by Memory Saver in this window.
      if (guest.hasDocument && !guest.elsewhere && !guest.error) {
        const entry = findPage(state.data, id)
        if (entry) s.inactivePages[id] = { profileId: guest.profileId, discardedURL: entry.page.url }
      }
      delete s.awake[id]
    }
  })
  if (archived) void request('archivedAutomatically', archived).catch(notifyError)
}

async function start() {
  const boot = await request('bootstrap', undefined)
  init(boot)
  if (boot.options.mode === 'browser') watchPins()
  if (boot.options.mode !== 'settings') {
    observeBattery()
    if (boot.options.mode !== 'little') watchTabVisits()
    trackWindow()
  }
  const on = window.arc.on
  on('patch', acceptPatch)
  on('sidebarRestored', acceptRestore)
  on('switchReady', ({ report, downloads, activity, window: frame }) => {
    update((s) => {
      const space = s.data.spaces.find((x) => x.id === report.spaceId)
      if (!space || s.options.mode !== 'browser') return
      s.intro = false
      s.downloads = downloads
      if (report.device?.libraryPage) {
        s.lastLibrary = report.device.libraryPage
        s.libraryDownload = undefined
      }
      if (activity.length) s.tabActivity = latestActivity([...s.tabActivity, ...activity])
      if (frame) {
        Object.assign(s.selected, frame.selection)
        Object.assign(s.selectedPanes, frame.selectedPanes)
        const { folders, collapsed, peeked, foldedGroups, ...layout } = frame.layout
        Object.assign(s.layout, layout)
        if (folders) Object.assign(s.layout.folders, folders)
        if (collapsed) Object.assign(s.layout.collapsed, collapsed)
        if (peeked) Object.assign((s.layout.peeked ??= {}), peeked)
        if (foldedGroups) Object.assign((s.layout.foldedGroups ??= {}), foldedGroups)
      }
      selectInWindow(s, frame?.selection[space.id] ?? space.activeId, space.id)
      if (report.layout) Object.assign(s.layout, report.layout)
    })
  })
  on('sheet', (sheet) => {
    const state = get()
    // A question in the first script can pause the document before
    // dom-ready. Its page must already be the active pane in this window.
    const { page, status } = current(state)
    if (
      sheet.kind === 'extensionReview'
        ? (sheet.action === 'install' || sheet.action === 'keepOff') && state.panel?.kind !== 'switchArc'
        : sheet.kind !== 'quit' &&
          sheet.kind !== 'profileMove' &&
          (state.intro ||
            state.panel ||
            state.library ||
            state.drag ||
            ('pageId' in sheet && page?.id !== sheet.pageId) ||
            ((sheet.kind === 'install' || status?.guestId !== undefined) &&
              status?.guestId !== sheet.guestId))
    ) {
      void request('sheetAnswer', { id: sheet.id, choice: 'cancel' })
      return
    }
    update((s) => {
      s.sheet = sheet
    })
  })
  on('sheetClosed', (id) =>
    update((s) => {
      if (s.sheet?.id === id) s.sheet = undefined
    }),
  )
  const modal = () => !!get().sheet || !!document.querySelector('dialog.dialog-sheet[open]')
  on('castRequest', (question) => {
    const s = get()
    const { page, status } = current(s)
    if (
      !page ||
      status?.guestId !== question.guestId ||
      s.panel ||
      s.sheet ||
      !s.focused ||
      s.intro ||
      s.drag ||
      s.library
    ) {
      void request('cast', { op: 'close', id: question.id })
      return
    }
    present({ kind: 'cast', pageId: page.id, ...question })
  })
  on('displayRequest', (question) => {
    const s = get()
    if (
      current(s).status?.guestId !== question.guestId ||
      s.panel ||
      s.sheet ||
      !s.focused ||
      s.intro ||
      s.drag ||
      s.library
    )
      return void request('chooseDisplay', { id: question.id })
    present({ kind: 'presentScreen', question })
  })
  on('displayDismiss', (id) => {
    const panel = get().panel
    if (panel?.kind === 'presentScreen' && panel.question.id === id) dismiss()
  })
  on('sharing', (sharing) =>
    update((s) => {
      s.sharing = sharing
    }),
  )
  on('script', runScriptAction)
  on('pullCreated', pullCreated)
  on('historyChanged', (profileId) => {
    forgetSearch(profileId)
    if (
      get().closedPins.some((pin) => pin.profileId === profileId) ||
      get().tabActivity.some((row) => row.profileId === profileId)
    )
      update((s) => {
        s.tabActivity = s.tabActivity.filter((row) => row.profileId !== profileId)
        s.closedPins = s.closedPins.filter((pin) => pin.profileId !== profileId)
      })
  })
  on('extensionPanel', (panel) =>
    update((s) => {
      s.extensionPanel = panel ?? undefined
      if (panel?.profileId === s.readingProfile && panel) s.readingProfile = undefined
    }),
  )
  on('extensionAction', ({ id, profileId, pageId, guestId }) => {
    function matches() {
      const { profile, page, status } = current()
      return (
        !modal() &&
        !get().shortcutRecording &&
        get().options.mode !== 'incognito' &&
        profile.id === profileId &&
        page?.id === pageId &&
        status?.guestId === guestId
      )
    }
    if (!matches()) return
    void request('extensions', { profileId, op: 'list' })
      .then((items) => {
        const found = items.find((item) => item.id === id)
        if (found && matches()) runExtension(profileId, found)
      })
      .catch(notifyError)
  })
  on('littleTarget', (spaceId) =>
    update((s) => {
      s.littleTarget = spaceId
    }),
  )
  on('command', (id) => {
    if (modal()) {
      if (id === 'escape' || id === 'cancelPageUI' || id === 'closeWindow')
        document.querySelector<HTMLDialogElement>('dialog.dialog-sheet:modal')?.requestClose()
      return
    }
    if (get().shortcutRecording) return
    if (
      get().intro &&
      !(get().panel?.kind === 'switchArc' && isSwitchFind(id)) &&
      !['closeWindow', 'fullscreen', 'newWindow', 'settings', 'about'].includes(id)
    )
      return
    execute(id)
  })
  on('pageKey', ({ guestId, cmd, stroke, handled, released, offerId }) => {
    const s = get()
    const { page } = current(s)
    if (modal() || !page || s.awake[page.id]?.guestId !== guestId || s.intro || s.shortcutRecording)
      return
    if (!handled) {
      // A second press, dismissal or another shortcut may already have
      // settled the offer while the first key was still on the page.
      if (offerId !== undefined && (s.toast?.retry?.offerId !== offerId || s.toast.leaving)) return
      if (s.toast?.retry && !(cmd === 'escape' && s.toast.retry.exitFullscreen))
        update((d) => {
          d.toast = undefined
        })
      execute(cmd)
      if (released) finishSwitcher()
      return
    }
    if (cmd === 'escape') {
      // A press used by the page cancels the offer, including the second
      // press. The page always gets first refusal while a hint is visible.
      if (s.toast?.retry?.exitFullscreen)
        update((d) => {
          d.toast = undefined
        })
      if (s.peek && !s.mediaFullscreen && !s.panel && !s.find) askClosePeek('escape')
      else if (s.mediaFullscreen || s.find || s.panel || s.edge) execute('escape')
      return
    }
    let title = shortcutIndex.get(cmd)?.title
    if (!title) return
    if (cmd === 'sidebar')
      title = sidebarCommand(s.layout.sidebarHidden, s.mediaFullscreen ? s.edge : undefined)
    if (cmd === 'toolbar') title = s.layout.toolbar ? 'Hide Toolbar' : 'Show Toolbar'
    if (cmd === 'fullscreen') title = s.fullscreen ? 'Exit Full Screen' : 'Enter Full Screen'
    toast(
      'again to ' + title.replace(/…$/, ''),
      'Edit the shortcut',
      'settings:Shortcuts/' + cmd,
      undefined,
      { pageId: page.id, stroke, offerId },
    )
  })
  on('muteTabs', ({ profileId, mute }) => {
    const state = get()
    const live = new Set(
      Object.entries(state.awake)
        .filter(
          ([, guest]) =>
            guest.profileId === profileId && !guest.elsewhere && (guest.guestId || guest.hasDocument),
        )
        .map(([id]) => id),
    )
    if (!live.size) return
    const affected = Object.values(state.data.items).filter(
      (item) =>
        item.kind === 'tab' && item.pages.some((page) => live.has(page.id) && !!page.muted !== mute),
    )
    update((s) => {
      function set(page?: import('../shared/types').Page) {
        if (!page || !live.has(page.id)) return
        const guest = s.awake[page.id]
        if (!guest || guest.profileId !== profileId || guest.elsewhere) return
        if (mute) page.muted = true
        else delete page.muted
      }
      for (const row of affected) {
        const tab = s.data.items[row.id]
        if (tab?.kind === 'tab') tab.pages.forEach(set)
      }
      set(s.little)
      set(s.peek)
      Object.values(s.parked).forEach(set)
    })
  })
  on('arrivedTabs', ({ focus, live, profileId, spaceId, group }) => {
    if (focus) focusTab(focus, undefined, spaceId)
    if (live.length)
      update((s) => {
        if (group) setGroupFolded(s.layout, group.id, group.collapsed)
        for (const id of live) {
          if (s.awake[id]?.elsewhere) delete s.awake[id]
          const page = findPage(s.data, id)?.page
          if (page) wake(s, page, profileId)
        }
      })
  })
  on('aboutLink', (page) => openURL(page === 'project' ? 'https://www.chromium.org/' : 'arc://' + page))
  on('link', handleLink)
  on('extensionRestore', ({ key, profileId, entryId, when, pages }) => {
    // Recheck the committed entry inside the edit. A second window can
    // restore or remove it while the main process is dispatching.
    organize('Restore Tab', (s) => {
      if (s.options.mode !== 'browser' || current(s).profile.id !== profileId) return
      const row = recentEntries(readArchive(s.data), profileId).find((entry) => entry.id === entryId)
      if (
        !row ||
        row.when !== when ||
        row.tab.pages.length !== pages.length ||
        row.tab.pages.some((page, i) => page.url !== pages[i])
      )
        return
      const id = restore(s.data, entryId)
      const tab = id && tabById(s.data, id)
      if (!tab) return
      hidePanel(s)
      selectInWindow(s, tab.id, s.data.lastSpaceId)
      const page = activePage(tab)
      wake(s, page, profileId)
      s.awake[page.id].ticket = key
    })
    const { tab } = current()
    if (!tab || get().awake[activePage(tab).id]?.ticket !== key)
      void request('cancelTabRequest', key).catch(notifyError)
  })
  on('discardTab', ({ key, pageId, profileId, guestId, url }) => {
    const eligible = () => {
      const s = get()
      const live = s.awake[pageId]
      const entry = findPage(s.data, pageId)
      return (
        live?.guestId === guestId &&
        live.profileId === profileId &&
        !live.loading &&
        live.hasDocument &&
        !live.elsewhere &&
        entry?.page.url === url &&
        !protectedHere(s).has(entry.tab.id)
      )
    }
    const replace = async () => {
      if (!eligible() || !(await request('authorizeDiscard', key)) || !eligible()) return false
      update((s) => {
        const page = pageById(s, pageId)!
        const runtime = guestState(page, profileId)
        runtime.discardKey = key
        runtime.ticket = key
        runtime.loading = false
        delete runtime.loadStart
        s.awake[pageId] = runtime
      })
      return get().awake[pageId]?.discardKey === key
    }
    const cancel = () => request('cancelTabRequest', key)
    void replace()
      .then((ok) => (ok ? undefined : cancel()), cancel)
      .catch(notifyError)
  })
  on('extensionTab', (details) => {
    const { url, profileId, active, pinned, index, key, duplicate, optionsTitle, split, openerTabId } =
      details
    if (details.replaceExtension !== undefined) {
      const guest = details.replaceExtension
      const page = guestPageId(guest)
      const cancel = () => request('cancelTabRequest', key)
      if (!page) void cancel().catch(notifyError)
      else
        void replaceExtensionPage(page, guest, profileId, url, key)
          .then((ok) => (ok ? undefined : cancel()), cancel)
          .catch(notifyError)
      return
    }
    const opener = extensionOpener(openerTabId, profileId)
    if (openerTabId !== undefined && !opener) {
      void request('cancelTabRequest', key).catch(notifyError)
      return
    }
    const page = pageFor(url, optionsTitle)
    if (details.pageId) page.id = details.pageId
    if (opener) page.referrerPageId = opener.page.id
    if (split) {
      if (profileId !== split.profileId || !editExtensionSplit(split, key, { page, active }))
        void request('cancelTabRequest', key).catch(notifyError)
      return
    }
    const s = get()
    const space =
      current(s).profile.id === profileId
        ? current(s).space
        : s.data.spaces.find((v) => v.profileId === profileId)
    if (!space) return
    if (optionsTitle !== undefined) {
      // The Profile may have a sleeping options tab in a different Space.
      // Waking it keeps the original sidebar position after a relaunch.
      for (const tab of Object.values(s.data.items)) {
        if (tab.kind !== 'tab') continue
        const options = tab.pages.find((p) => p.url === url)
        if (!options) continue
        const pos = locate(s.data, tab.id, space.id)
        if (!pos || s.data.spaces.find((v) => v.id === pos.spaceId)?.profileId !== profileId) continue
        focusTab(tab.id, options.id, pos.spaceId)
        update((s) => {
          const live = s.awake[options.id]
          if (!live) return
          live.ticket = key
          if (!live.guestId && live.error) {
            live.loading = true
            delete live.error
            live.retryOptions = (live.retryOptions ?? 0) + 1
          }
        })
        return
      }
    }
    let destination: Position = { zone: pinned ? 'pinned' : 'today', index, spaceId: space.id }
    if (duplicate !== undefined) {
      // Preserve the source's Space and folder. A caller addressing one
      // split pane gets only that document. Favorites copy into Today.
      const source = matchGuest(duplicate)
      const pos = source && locate(s.data, source.tab.id, s.spaceId)
      if (!source || !pos || s.awake[source.page.id]?.profileId !== profileId) return
      destination =
        pos.zone === 'favorites'
          ? { zone: 'today', spaceId: space.id }
          : { ...pos, index: (pos.index ?? -1) + 1 }
      if (source.page.url === url) {
        page.title = source.page.title
        page.favicon = source.page.favicon
        void request('cloneHistory', {
          profileId,
          pages: [{ from: source.page.id, to: page.id }],
        }).catch(notifyError)
      }
    }
    openURL(url, {
      page,
      background: !active,
      destination,
      referrerId: opener?.tab.id,
      referrerPageId: opener?.page.id,
    })
    update((s) => {
      if (s.awake[page.id]) s.awake[page.id].ticket = key
    })
  })
  function guestPageId(id: number) {
    const { awake } = get()
    return Object.keys(awake).find((p) => awake[p].guestId === id)
  }
  function matchGuest(id: number) {
    const pageId = guestPageId(id)
    return pageId ? findPage(get().data, pageId) : undefined
  }
  // Resolve the live pane again after IPC. The user can close it or
  // move it into another window before the queued edit arrives.
  function extensionOpener(id: number | undefined, profile: string | undefined) {
    if (id === undefined || !profile) return
    const opener = matchGuest(id)
    if (!opener) return
    const live = get().awake[opener.page.id]
    return live?.profileId === profile && !live.elsewhere ? opener : undefined
  }
  on('clearTabZoom', ({ id, owner }) => {
    const pageId = guestPageId(id)
    if (!pageId) return
    update((s) => {
      const live = s.awake[pageId]
      if (live?.tabZoom?.owner === owner) delete live.tabZoom
    })
  })
  on('translationModelsCleared', forgetTranslationModels)
  on('tabRetention', ({ id, autoDiscardable }) => {
    const pageId = guestPageId(id)
    if (!pageId) return
    update((s) => {
      const live = s.awake[pageId]
      if (live?.guestId === id && !live.elsewhere) live.autoDiscardable = autoDiscardable
    })
  })
  on('guestReady', ({ pageId, profileId, id, fileURL, tabZoom, autoDiscardable }) => {
    update((s) => {
      const runtime = s.awake[pageId]
      if (runtime && !runtime.elsewhere && runtime.profileId === profileId) {
        if (runtime.guestId !== id) {
          delete runtime.blockedPopups
          runtime.tabZoom = tabZoom
          runtime.autoDiscardable = autoDiscardable
        }
        runtime.guestId = id
        if (fileURL && localFile(runtime.initialURL)) runtime.fileURL = fileURL
      }
    })
  })
  on('stayedOnPage', ({ id, pageId, url, title }) => {
    update((s) => {
      const page = pageById(s, pageId)
      const r = s.awake[pageId]
      if (!page || r?.guestId !== id) return
      r.loading = false
      r.error = undefined
      page.url = url
      if (title) page.title = title
    })
  })
  on('guestPopups', ({ pageId, id, count }) => {
    update((s) => {
      const runtime = s.awake[pageId]
      if (runtime?.guestId === id) runtime.blockedPopups = count
    })
  })
  on('guestAudio', ({ pageId, id, audible }) => {
    update((s) => {
      const runtime = s.awake[pageId]
      if (runtime?.guestId === id) runtime.audible = audible
    })
  })
  on('yieldPage', ({ id, profileId }) => {
    update((s) => {
      const r = s.awake[id]
      if (!r || r.profileId !== profileId) return
      s.permissions = s.permissions.filter((p) => p.guestId !== r.guestId)
      s.awake[id] = {
        profileId,
        initialURL: r.initialURL,
        lastUsed: r.lastUsed,
        back: false,
        forward: false,
        loading: false,
        audible: false,
        elsewhere: true,
      }
      if (s.mediaFullscreen === id) s.mediaFullscreen = undefined
    })
  })
  on('notificationClicked', (id) => {
    const item = matchGuest(id)
    if (item) focusTab(item.tab.id, item.page.id)
  })
  on('showPlayerTab', (id) => {
    const page = guestPageId(id)
    if (page) focusPlayerTab(page)
  })
  on('selectGuest', (id) => {
    const item = matchGuest(id)
    if (item && current().page?.id !== item.page.id) focusTab(item.tab.id, item.page.id)
  })
  on('downloadNavigation', ({ pageId, guestId }) => finishDownloadNavigation(pageId, guestId))
  on('childClosed', (id) => {
    const pageId = guestPageId(id)
    if (pageId) closeChildPage(pageId)
  })
  on('closeGuest', (id) => {
    const item = matchGuest(id)
    if (!item) return
    if (item.tab.pages.length > 1) void separate(item.tab.id, item.page.id, true)
    else void closeTabs([item.tab.id])
  })
  on('extensionTabState', (change) => {
    const { key, id, pinned, muted, move, group, zoom, highlight, split, openerTabId } = change
    if (split) {
      if (!editExtensionSplit(split, key)) void request('cancelTabRequest', key).catch(notifyError)
      return
    }
    const pageId = guestPageId(id)
    if (!pageId) return
    const here = get()
    const opener = extensionOpener(openerTabId, here.awake[pageId]?.profileId)
    if (
      openerTabId !== undefined &&
      (!opener || opener.page.id === pageId || !findPage(here.data, pageId))
    ) {
      void request('cancelTabRequest', key).catch(notifyError)
      return
    }
    if (highlight && !here.drag && !here.sheet && !here.permissions.length && !here.editing) {
      const { pages, spaceId } = highlight
      const profile = here.awake[pageId]?.profileId
      if (
        profile &&
        pages[0] === pageId &&
        pages.every((p) => {
          const live = here.awake[p]
          return live?.profileId === profile && live.guestId && !live.elsewhere
        })
      ) {
        const target = extensionHighlight(here.data, pages, profile, spaceId)
        if (target?.spaceId === spaceId) focusTab(target.ids[0], pageId, spaceId, { rows: target.ids })
      }
    }
    const item = pinned === undefined ? undefined : findPage(here.data, pageId)
    const pos = item && locate(here.data, item.tab.id, here.spaceId)
    if (item && pos && here.options.mode === 'browser' && pinned !== (pos.zone !== 'today'))
      pin(item.tab, pos.spaceId)
    if (
      group &&
      !here.drag &&
      !here.editing &&
      !here.sheet &&
      !here.permissions.length &&
      group.profileId === here.awake[pageId]?.profileId
    ) {
      organize(
        group.label,
        (s) => {
          applyGroup(s.data, s.layout, group)
        },
        group.order ? group.rows : undefined,
      )
    }
    if (move) {
      let applied = false
      if (
        move.profileId === here.awake[pageId]?.profileId &&
        !here.drag &&
        !here.editing &&
        !here.sheet &&
        !here.permissions.length
      ) {
        organize(
          move.moved.ids.length === 1 ? 'Move Tab' : 'Move Tabs',
          (s) => {
            applied = applyExtensionMove(s.data, move)
          },
          move.moved,
        )
      }
      if (!applied) {
        void request('cancelTabRequest', key).catch(notifyError)
        return
      }
    }
    update((s) => {
      const live = s.awake[pageId]
      if (live?.guestId !== id) return
      const page = pageById(s, pageId)
      if (opener) {
        const child = findPage(s.data, pageId)
        if (child) {
          child.page.referrerPageId = opener.page.id
          if (child.tab.pages.length === 1) child.tab.referrerId = opener.tab.id
        }
      }
      if (page && muted !== undefined) page.muted = muted
      if (page && zoom) {
        const profile = s.data.profiles.find((p) => p.id === live.profileId)
        const url = webURL(page.url)
        // Navigation can win the race with a queued change.
        if (profile && url?.hostname === zoom.host) {
          const design = visualBoost(s, profile.id, page)
          if ('mode' in zoom) {
            if (zoom.mode === 'default') delete live.tabZoom
            else {
              const factor =
                zoom.mode === 'disabled'
                  ? defaultZoom(profile)
                  : requestedZoom(live.tabZoom, profile, page, design)
              live.tabZoom = { owner: zoom.owner, mode: zoom.mode, factor }
            }
          } else if (live.tabZoom) {
            if (live.tabZoom.mode !== 'disabled')
              live.tabZoom.factor = zoom.factor || defaultZoom(profile)
          } else {
            page.zoom = zoom.factor || defaultZoom(profile)
            setPageZoom(profile, url, page.zoom, design)
          }
        }
      }
      live.ticket = key
    })
  })
  on('permission', (p) =>
    update((s) => {
      // An unopened address-bar request must not disable browsing, drag
      // gestures or a different permission that needs a full prompt.
      const queue = p.quiet ? s.quietPermissions : s.permissions
      const index = queue.findIndex((item) => item.id === p.id)
      if (index < 0) queue.push(p)
      else queue[index] = p
    }),
  )
  on('permissionClosed', (id) =>
    update((s) => {
      s.permissions = s.permissions.filter((p) => p.id !== id)
      s.quietPermissions = s.quietPermissions.filter((p) => p.id !== id)
    }),
  )
  on('quietDownloadsChanged', (profiles) => {
    update((s) => {
      s.quietDownloadProfiles = profiles
      const popup = s.downloadPopup
      if (!popup || !profiles.includes(popup.profileId)) return
      const file = s.downloads.find((d) => d.id === popup.id)
      if (!file?.insecure && file?.state !== 'blocked') s.downloadPopup = undefined
    })
  })
  on('download', (d) => {
    update((s) => {
      const index = s.downloads.findIndex((v) => v.id === d.id)
      if (index === -1) s.downloads.unshift(d)
      else s.downloads[index] = d
      if (s.littleTransfers && !runningDownload(d))
        s.littleTransfers = s.littleTransfers.filter((id) => id !== d.id)
    })
  })
  on('downloadLinks', (items) => {
    const byId = new Map(items.map((item) => [item.id, item]))
    update((s) => {
      s.downloads.forEach((item, index) => {
        const replacement = byId.get(item.id)
        if (replacement) s.downloads[index] = replacement
      })
    })
  })
  on('removeDownload', (removed) => {
    const ids = new Set(Array.isArray(removed) ? removed : [removed])
    update((s) => {
      s.downloads = s.downloads.filter((d) => !ids.has(d.id))
      if (s.downloadPopup && ids.has(s.downloadPopup.id)) s.downloadPopup = undefined
      if (s.littleTransfers) s.littleTransfers = s.littleTransfers.filter((id) => !ids.has(id))
    })
  })
  on('linkPoint', moveLinkPreview)
  on('linkKeys', (keys) =>
    update((s) => {
      s.linkKeys = keys
    }),
  )
  on('shortcutRelease', finishSwitcher)
  on('cancelSwitcher', () => {
    if (get().panel?.kind === 'switcher') closePanel()
  })
  on('context', (e) => {
    const state = get()
    const id = Object.keys(state.awake).find((k) => state.awake[k].guestId === e.id)
    const page = id && pageById(state, id)
    if (!page || page.url !== e.link) return
    if (e.action === 'quote') void shareQuote(page)
    if (e.action === 'translate') translateFromMenu(page, e.target)
    if (e.action === 'translateSelection' && current(state).page?.id === page.id) {
      const language = state.awake[page.id]?.language
      if (language)
        present({
          kind: 'translateSelection',
          id: page.id,
          document: language.document,
          url: page.url,
          text: e.text,
          target: e.target,
        })
    }
    if (e.action === 'captureImage' && current(state).page?.id === page.id)
      update((s) => {
        s.panel = { kind: 'capture', mode: 'image', box: e.box }
      })
  })
  on('toast', (message) => toast(message))
  on('playbackBlocked', ({ guestId, pageId }) => {
    const active = () => current().page?.id === pageId && current().status?.guestId === guestId
    if (!active()) return
    const expectedURL = current().page?.url
    toast('Playback paused', 'Resume', () => {
      if (active())
        void request('guest', { id: guestId, op: 'playAfterHandoff', expectedURL }).catch(notifyError)
    })
  })
  on('performanceNotice', offerPerformanceReview)
  on('fullscreen', ({ active, remind }) => {
    update((s) => {
      s.fullscreen = active
    })
    if (active && remind && !get().mediaFullscreen && !get().intro) {
      const key = exitShortcut(get().data.settings.shortcuts, isMac())
      if (!key) return
      const name = key === 'Escape' ? 'Escape' : shortcutText(key, isMac())
      showToast({ message: 'To exit full screen, press ' + name + '.', fullscreenWindow: key })
    }
  })
  on('playerEntered', ({ guestId, priorFullscreen }) => {
    const { page, status } = current()
    if (!page || status?.guestId !== guestId) return
    update((s) => {
      s.edge = false
      s.mediaFullscreen = page.id
    })
    if (!priorFullscreen && get().mediaFullscreen === page.id)
      showToast({ message: 'To exit full screen, press Escape.', fullscreenPage: page.id })
  })
  on('archiveEducation', (education) =>
    update((s) => {
      s.archiveEducation = education
    }),
  )
  on('littleWindowsChanged', (available) =>
    update((s) => {
      s.hasLittleWindows = available
    }),
  )
  on('buildNotice', (notice) =>
    update((s) => {
      s.buildNotice = notice
    }),
  )
  on('maxDisabledByPolicy', (disabled) =>
    update((s) => {
      s.maxDisabledByPolicy = disabled
      if (disabled) {
        s.instant = undefined
        s.tidyToday = undefined
      }
    }),
  )
  on('appearance', (value) =>
    update((s) => {
      s.dark = value.dark
      s.systemDark = value.systemDark
      s.macOSMajor = value.macOSMajor ?? s.macOSMajor
      s.legacyScrollers = value.legacyScrollers
      s.accent = value.accent
    }),
  )
  on('extensionDismissed', (guestId) =>
    requestAnimationFrame(() => {
      const s = get()
      const { page, status } = current(s)
      if (
        !page ||
        status?.guestId !== guestId ||
        !s.focused ||
        modal() ||
        s.panel ||
        s.find ||
        s.editing ||
        s.sidebarRing ||
        s.library ||
        s.drag ||
        s.intro ||
        s.peekClose ||
        document.activeElement?.matches(
          'input, textarea, [contenteditable=true], [contenteditable=plaintext-only]',
        )
      )
        return
      liveViews.get(page.id)?.focus()
    }),
  )
  on('focus', (value) =>
    update((s) => {
      s.focused = value
      if (value) s.focusRevision++
      if (!value && s.toast?.retry) s.toast = undefined
      if (
        !value &&
        s.panel &&
        ['switcher', 'pull', 'appPreview', 'recentPages', 'folder'].includes(s.panel.kind)
      ) {
        s.panel = undefined
        s.anchor = undefined
      }
      if (!value && !s.panel && !s.drag) s.edge = false
    }),
  )
  on('swipe', (value) => {
    if (!modal()) nativeSwipe(value)
  })
  window.addEventListener('keydown', handleKey)
  window.addEventListener('keyup', (e) => {
    if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) finishSwitcher(e.key)
  })
  window.addEventListener(
    'pointerdown',
    (e) => {
      const target = e.target as Element
      const state = get()
      if (modal() || state.panel?.kind !== 'bar' || target.closest('.command')) return
      // Below an empty Little Arc's results there is no underlying page
      // to focus. Keep the search and its insertion point intact.
      if (state.options.mode === 'little' && !state.little && !state.sheet) {
        e.preventDefault()
        return
      }
      // Let the New Tab row toggle the open search on click, just like
      // its shortcut. Closing on press would reopen it on release.
      if (e.button === 0 && state.panel.mode === 'new' && target.closest('.sidebar .side-row.new-tab'))
        return
      if (e.button === 0 && target.closest('.space-dot') && followsSpace(state)) return
      dismissBarOutside(!!target.closest('.sidebar'))
    },
    true,
  )
  watchSidebarDrops(modal)
  window.addEventListener('dragover', (e) => {
    e.preventDefault()
  })
  window.addEventListener('drop', (e) => {
    const handled = e.defaultPrevented
    e.preventDefault()
    if (
      handled ||
      !e.isTrusted ||
      !e.dataTransfer?.files.length ||
      modal() ||
      (e.target instanceof Element &&
        e.target.closest('input,textarea,[contenteditable=true],.easel-editor'))
    )
      return
    const files = Array.from(e.dataTransfer.files)
    void window.arc
      .openDroppedFiles(files)
      .then((opened) => {
        opened.forEach(({ url, title }, i) => openURL(url, { title, background: i > 0 }))
        if (opened.length !== files.length)
          toast(opened.length ? 'Some files could not be opened.' : 'This file could not be opened.')
      })
      .catch(notifyError)
  })
  void request('listening', undefined)
  createRoot(document.getElementById('root')!).render(<App />)
  if (boot.options.url && boot.options.mode !== 'little')
    openURL(boot.options.url, {
      page: boot.initialChildId ? { ...pageFor(boot.options.url), id: boot.initialChildId } : undefined,
      destination: { spaceId: boot.options.spaceId ?? get().spaceId, zone: 'today' },
    })
  if (boot.options.command) execute(boot.options.command)
  if (boot.recovered) toast('Recovered your sidebar from a previous save.')
  if (boot.options.mode === 'little') {
    let active = Date.now()
    // Respect changes to the interval and never close the foreground window.
    on('focus', () => {
      active = Date.now()
    })
    setInterval(() => {
      const s = get()
      const hours = s.data.settings.littleArchiveHours
      if (s.focused || s.permissions.length || !hours) {
        active = Date.now()
        return
      }
      if (Date.now() - active >= hours * HOUR) void request('window', 'close')
    }, 30_000)
  }
  if (boot.options.mode === 'browser') {
    maintain()
    setInterval(maintain, 60_000)
  }
}
void start().catch((e) => {
  console.error(e)
  document.getElementById('root')!.textContent = 'Arc could not open this profile. ' + String(e)
})
