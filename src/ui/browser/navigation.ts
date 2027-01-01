import type { VisitKind } from '../../shared/historyImport'
import { selectionPins } from '../../shared/sidebarSelection'
import { protectedHere } from './protectedTabs'
import { maxEnabled } from '../../shared/max'
import { noticeFrame } from '../webui/noticeSearch'
import { pageSelection } from '../../shared/quotes'
import { jumpToSelection } from '../../shared/jumpSelection'
import {
  archivedFolderToReopen,
  rememberFolder,
  reopenFolder,
  restoreArchivedFolder,
} from '../../shared/closedFolders'
import { shortcutText } from '../../shared/commands'
import { forgetVisit } from '../../shared/tabTimes'
import { readArchive } from '../../shared/archivePatches'
import { listCommandTab, openFolderPins } from '../../shared/folderListing'
import { TabHistory } from '../../shared/tabHistory'
import { settingsURL, type SettingsRoute } from '../../shared/browserSettings'
import { webDocumentURL, webUIEntry, visitWebUI } from '../../shared/webUI'
import { ignoresCache } from './site'
import { animatePeek } from './peekMotion'
import type { GuestOp, LinkMessage } from '../../shared/bridge'
import type { Axis, ID, Page, Position, Tab } from '../../shared/types'
import {
  activePage,
  addTab,
  archiveTab,
  backToReferrer,
  bookmark,
  closeItem,
  combine,
  findPage,
  descendants,
  selectionContents,
  selectionRoots,
  sameTabPages,
  locate,
  MAX_PANES,
  nextLinkIndex,
  referrerRow,
  linkFrom,
  pageFor,
  resetPage,
  restore,
  selectTab,
  activateTab,
  spaceById,
  splitApart,
  tabById,
  tabFor,
  tabsIn,
  togglePin,
  moveItems,
  separatePage,
  separateSavedTab,
} from '../../shared/workspace'
import { localFile } from '../../shared/localFile'
import { defaultHandler } from '../../shared/protocolHandlers'
import { extensionDocumentKey } from '../../shared/extensionOptions'
import {
  displayURL,
  documentURL,
  hostOf,
  internalURL,
  restoreInLittle,
  littleArchivePage,
  linkDestination,
  routedSpace,
  secureWebOrigin,
  sourceURL,
  webURL,
} from '../../shared/urls'
import {
  cancelInstant,
  current,
  queueBackgroundTabs,
  promotionSpace,
  get,
  followsSpace,
  hidePanel,
  retireDownloadStep,
  liveViews,
  notifyError,
  organize,
  irreversible,
  pageAddress,
  pageById,
  present,
  libraryDestination,
  showLibrary,
  syncPeeks,
  request,
  selectInWindow,
  subscribe,
  toast,
  showToast,
  update,
  wake,
  type BarMode,
  type DeveloperEdit,
  type BrowserState,
} from '../store'

export function focusContent() {
  requestAnimationFrame(() => {
    const { page } = current()
    if (page && get().focused && !get().panel && !get().find && !get().editing && !get().sidebarRing) {
      if (page.url.startsWith('arc://note/')) {
        const sheet = document.querySelector<HTMLElement>(
          '.page-frame.visible[data-page="' + CSS.escape(page.id) + '"] .note-editor',
        )
        if (sheet && !sheet.contains(document.activeElement))
          sheet.querySelector<HTMLElement>('.rich-note,textarea')?.focus({ preventScroll: true })
      } else if (!documentURL(page.url)) {
        // Selecting another split can leave the old site's text field
        // accepting keystrokes while every page command goes elsewhere.
        const frame = document.querySelector<HTMLElement>(
          '.page-frame.split.visible[data-page="' + CSS.escape(page.id) + '"]',
        )
        const target = frame?.querySelector<HTMLElement>('.web-settings, iframe[data-notices]') ?? frame
        if (target && !target.contains(document.activeElement)) target.focus({ preventScroll: true })
      } else liveViews.get(page.id)?.focus()
    }
  })
}

export function focusPlayerTab(pageId: ID) {
  const state = get()
  const live = state.awake[pageId]
  if (!live || current(state).page?.id === pageId) return
  const match = findPage(state.data, pageId)
  if (!match) return
  // Space deletion or a Profile change can invalidate the saved place.
  // Normal tab lookup still follows an unpinned or moved tab.
  const source = state.data.spaces.find(
    (space) => space.id === live.lastVisibleSpace && space.profileId === live.profileId,
  )
  focusTab(match.tab.id, pageId, source?.id)
}

export function focusTab(id: ID, pageId?: ID, spaceId?: ID, source?: 'command' | { rows: ID[] }) {
  const state = get()
  const pos = locate(state.data, id, spaceId ?? state.spaceId)
  if (!pos || !tabById(state.data, id)) return
  update((s) => {
    hidePanel(s)
    s.editing = undefined
    const tab = activateTab(s.data, id, pos.spaceId, pageId)
    if (!tab) return
    if (source === 'command' && pos.folderId) listCommandTab(s.data, s.layout, id, pos.spaceId)
    selectInWindow(s, id, pos.spaceId, tab)
    if (typeof source === 'object') {
      for (const row of source.rows) listCommandTab(s.data, s.layout, row, pos.spaceId)
      if (source.rows.length > 1) {
        s.multi = source.rows
        s.multiAnchor = id
      }
    }
    for (const page of tab.pages) if (s.awake[page.id]) s.awake[page.id].lastUsed = Date.now()
  })
  focusContent()
}

export function focusSpace(id: ID, source?: 'switch' | 'drag') {
  const state = get()
  if (!state.data.spaces.some((space) => space.id === id)) return
  const keepBar = source === 'switch' && followsSpace(state)
  update((s) => {
    const space = spaceById(s.data, id)
    const tabId = s.selected[id] === undefined ? space.activeId : s.selected[id]
    s.data.lastSpaceId = id
    selectInWindow(s, tabId, id)
    if (tabId) selectTab(s.data, tabId, id, s.selectedPanes[id])
    s.editing = undefined
    if (!keepBar) hidePanel(s)
    else if (space.profileId !== current(state).profile.id) {
      // Never hand the old Profile's query or site scope to the next
      // search provider. The Profile key also clears field undo history.
      s.panel = { kind: 'bar', mode: 'new' }
    }
  })
  if (source !== 'drag' && !keepBar) focusContent()
}

export function moveSpace(delta: number, wrap = true) {
  const {
    data: { spaces },
    spaceId,
  } = get()
  const next = spaces.findIndex((s) => s.id === spaceId) + delta
  if (!wrap && next < 0) {
    showLibrary(libraryDestination(get(), true))
    return
  }
  // A discrete system swipe has no overscroll or hold. Creation at this
  // edge belongs to the continuous sidebar gesture.
  if (!wrap && next === spaces.length) return
  const space = spaces[wrap ? (next + spaces.length) % spaces.length : next]
  if (space) focusSpace(space.id, 'switch')
}

const visits = new TabHistory()
export function watchTabVisits() {
  let previous: BrowserState | undefined
  function observe() {
    const s = get()
    if (
      previous &&
      previous.spaceId === s.spaceId &&
      previous.selected === s.selected &&
      previous.data.items === s.data.items &&
      previous.data.spaces === s.data.spaces &&
      previous.intro === s.intro
    )
      return
    previous = s
    if (!s.intro) visits.record(current(s).tab?.id, s.spaceId)
  }
  observe()
  return subscribe(observe)
}
export function visitTab(direction: -1 | 1) {
  const next = visits.step(get().data, direction)
  if (next) focusTab(next.id, undefined, next.spaceId)
}

export function cycleTab(delta: number) {
  const { tab, space } = current()
  const ids = tabsIn(get().data, space, true, true, get().layout)
  if (!ids.length) return
  const index = tab ? ids.indexOf(tab.id) : -1
  const from = index < 0 && delta < 0 ? 0 : index
  focusTab(ids[(from + delta + ids.length) % ids.length])
}

export function openBar(
  mode: BarMode | 'chat' = 'new',
  text?: string,
  {
    destination,
    before,
    compact,
    developerEdit,
  }: {
    destination?: Position
    before?: boolean
    compact?: boolean
    developerEdit?: DeveloperEdit
  } = {},
) {
  const compose = mode === 'chat' && maxEnabled(get(), 'chatGPT')
  if (mode === 'chat') mode = 'new'
  const panel = get().panel
  const placement = compact
    ? 'compact'
    : mode === 'location' &&
        (!text || developerEdit) &&
        !get().library &&
        !get().peek &&
        document.querySelector('.page-frame.active.visible .dev-toolbar')
      ? 'developer'
      : undefined
  if (panel?.kind === 'bar' && panel.mode === mode && !!panel.compose === compose && !text) {
    present()
    focusContent()
  } else {
    update((s) => {
      s.editing = undefined
      s.library = undefined
      s.find = undefined
      // The Command Bar can operate on the selected rows just like Tabs.
      // A destination picker instead belongs to an individual page.
      if (destination || compose || mode === 'move' || mode === 'split' || mode === 'vertical')
        s.multi = []
      hidePanel(s)
      if (placement === 'developer' && developerEdit) s.developerDraft = text
      s.panel = { kind: 'bar', mode, text, destination, before, placement, compose, developerEdit }
    })
  }
}

export function leavePlayer(pageId: ID) {
  const state = get()
  const id = state.awake[pageId]?.guestId
  const detached = () =>
    update((s) => {
      if (s.mediaFullscreen === pageId) {
        s.mediaFullscreen = undefined
        s.edge = false
      }
    })
  if (id && liveViews.has(pageId)) {
    // Keep the full-bleed surface until Chromium confirms the transition
    // via leave-html-full-screen. A destroyed guest cannot confirm it.
    void request('guest', { id, op: 'exitPlayer' }).catch(detached)
  } else detached()
}

export function openSettingsRoute(page: Page, route: SettingsRoute) {
  openWebUI(page, settingsURL(route))
}

export function openWebUI(page: Page, url: string, typing = false) {
  const entry = webUIEntry(url)
  if (!entry || pageAddress(page) === entry.url) return
  update((s) => {
    const p = pageById(s, page.id)
    if (!p || p.url !== page.url) return
    const from = webUIEntry(pageAddress(p, s))
    if (!from) return
    const history = s.webUIHistory[p.id]
    // CrRouter updates one entry during a burst of keystrokes. The first
    // edit after a pause or Back starts a fresh, independently reachable one.
    const now = performance.now()
    const dwell = entry.url.startsWith('arc://bookmarks') ? 200 : 2000
    const replace = typing && history?.typedAt !== undefined && now - history.typedAt < dwell
    const base = webDocumentURL(entry.url, p.url)
    s.webUIHistory[p.id] = {
      ...visitWebUI(history, from, entry, replace),
      typedAt: typing ? now : undefined,
      profileId: history?.profileId ?? (base !== entry.url ? current(s).profile.id : undefined),
      reload: history?.reload,
    }
    Object.assign(p, { ...entry, url: base })
    if (!typing) hidePanel(s)
  })
}

function moveInWebUI(op: GuestOp, page: Page, index?: number) {
  const s = get()
  const currentEntry = webUIEntry(page.url)!
  const stack = s.webUIHistory[page.id] ?? visitWebUI(undefined, currentEntry, currentEntry)
  if (op === 'history') return stack
  if (op === 'print') return noticeFrame(page.id)?.contentWindow?.print()
  if (op === 'jumpSelection') {
    const doc = noticeFrame(page.id)?.contentDocument
    if (doc) jumpToSelection(pageSelection(doc), doc)
    return
  }
  if (op === 'selection' || op === 'findSelection')
    return noticeFrame(page.id)?.contentWindow?.getSelection()?.toString().trim()
  if (op === 'reload' || op === 'hardReload') {
    update((draft) => {
      draft.webUIHistory[page.id] = { ...stack, reload: performance.now(), typedAt: undefined }
    })
    return
  }
  if (op !== 'back' && op !== 'forward' && op !== 'restore') return
  const next = op === 'restore' ? index : stack.index + (op === 'back' ? -1 : 1)
  if (next === undefined || !Number.isInteger(next)) return
  const entry = stack.entries[next]
  if (!entry) return op === 'back' ? 'noBackEntry' : undefined
  update((draft) => {
    const p = pageById(draft, page.id)
    if (!p || p.url !== page.url) return
    draft.webUIHistory[page.id] = { ...stack, index: next, typedAt: undefined }
    Object.assign(p, { ...entry, url: webDocumentURL(entry.url, p.url) })
    hidePanel(draft)
  })
  return undefined
}

// A discrete macOS swipe (including a mouse driver's Back gesture)
// traverses just the page's history. A two-finger scroll can also
// dismiss Little Arc. Keyboard/menu Back can return a Today tab to its
// opener, but must never close Little Arc at its first entry.
export async function guestAction(
  action: GuestOp | 'pageBack' | 'swipeBack',
  page = current().page,
  index?: number,
  expectedURL?: string,
) {
  if (!page) return
  const op =
    action === 'pageBack' || action === 'swipeBack'
      ? 'back'
      : action === 'reload' && ignoresCache(page)
        ? 'hardReload'
        : action
  let result
  const id = get().awake[page.id]?.guestId
  if (webUIEntry(page.url)) {
    if (
      op === 'restore' &&
      expectedURL &&
      index !== undefined &&
      get().webUIHistory[page.id]?.entries[index]?.url !== expectedURL
    )
      return
    result = moveInWebUI(op, page, index)
  } else {
    if (!id && extensionDocumentKey(page.url) && (op === 'reload' || op === 'hardReload')) {
      update((s) => {
        const live = s.awake[page.id]
        if (live) {
          live.loading = true
          delete live.error
          live.retryOptions = (live.retryOptions ?? 0) + 1
        }
      })
      return
    }
    if (!id) return
    if ((op === 'reload' || op === 'hardReload') && webURL(page.url))
      update((s) => {
        const runtime = s.awake[page.id]
        if (runtime?.guestId === id) runtime.pendingVisit = { url: page.url, kind: 'reload' }
      })
    result = await request('guest', { id, op, index, expectedURL }).catch(notifyError)
  }
  if (op !== 'back' || result !== 'noBackEntry') return result
  if (action === 'pageBack') return
  const s = get()
  const { page: active, tab } = current(s)
  if (active?.id !== page.id || active.url !== page.url || s.awake[page.id]?.guestId !== id) return
  if (s.little?.id === page.id) {
    if (action === 'swipeBack') await request('window', 'close')
    return
  }
  if (!tab) return
  const parent = backToReferrer(s.data, page.id, s.spaceId)
  if (parent) void closeTabs([tab.id], false, false, parent.id)
}

function loadInGuest(id: ID, url: string, transition?: VisitKind) {
  const view = liveViews.get(id)
  if (!view) return
  if (sourceURL(url)) {
    void request('guest', { id: view.getWebContentsId(), op: 'loadSource', expectedURL: url }).catch(
      notifyError,
    )
    return
  }
  if (!webURL(url)) return
  if (transition) {
    void request('guest', {
      id: view.getWebContentsId(),
      op: 'openAddress',
      expectedURL: url,
      transition,
    }).catch(notifyError)
    return
  }
  void view.loadURL(url).catch((error: Error) => {
    if (!error.message.includes('ERR_ABORTED')) console.warn(error.message)
  })
}

// Switching away from a packaged extension requires a fresh web guest.
// Keep the original Arc pane, selection and pin, even in a hidden Space.
export async function replaceExtensionPage(
  id: ID,
  guestId: number,
  profileId: ID,
  url: string,
  key: string,
) {
  const valid = () => {
    const s = get()
    const live = s.awake[id]
    const page = pageById(s, id)
    return (
      page &&
      extensionDocumentKey(page.url) &&
      live?.guestId === guestId &&
      live.profileId === profileId &&
      !live.elsewhere
    )
  }
  if (!webURL(url) || !valid() || !(await canLeave([id])) || !valid()) return false
  update((s) => {
    const page = pageById(s, id)!
    setDestination(s, page, url)
    wake(s, page, profileId)
    s.awake[id].ticket = key
  })
  return get().awake[id]?.ticket === key
}

function setDestination(s: BrowserState, page: Page, url: string, title?: string) {
  if (s.find?.pageId === page.id) s.find = undefined
  if (page.url !== url) delete page.toolbarColor
  page.url = url
  page.title = title || displayURL(url)
  page.favicon = undefined
  delete page.developer
  delete page.zoom
}

export async function replacePage(id: ID, url: string, title = '', transition?: VisitKind) {
  if (!documentURL(url) && !internalURL(url)) return
  const previous = pageById(get(), id)
  if (!previous) return
  const entry = webUIEntry(url)
  if (entry && webUIEntry(previous.url) && pageAddress(previous) !== entry.url)
    return openWebUI(previous, entry.url)
  if (entry) {
    title = entry.title
    url = webDocumentURL(entry.url)
  }
  const reload = previous.url === url
  const live = !reload && !!get().awake[id]?.hasDocument && liveViews.has(id)
  const changeSession =
    localFile(previous.url)?.id !== localFile(url)?.id ||
    extensionDocumentKey(previous.url) !== extensionDocumentKey(url)
  if (live && (internalURL(url) || changeSession)) {
    if (!(await canLeave([id])) || pageById(get(), id)?.url !== previous.url) return
  }
  update((s) => {
    const page = pageById(s, id)
    if (!page) return
    hidePanel(s)
    // The current document can veto the new location. Let did-navigate
    // commit a live web destination and its per-host preferences together.
    if (!reload && (!live || !(webURL(url) || sourceURL(url)) || changeSession)) {
      if (changeSession) delete s.awake[id]
      setDestination(s, page, url, title)
      if (entry && entry.url !== url)
        s.webUIHistory[id] = { ...visitWebUI(undefined, entry, entry), profileId: current(s).profile.id }
    }
    const runtime = s.awake[id]
    if (runtime) {
      delete runtime.error
      runtime.pendingVisit = transition && webURL(url) ? { url, kind: transition } : undefined
      runtime.loading = true
      runtime.loadStart = performance.now()
      runtime.lastUsed = Date.now()
    }
  })
  if (reload && !(transition && webURL(url) && liveViews.has(id))) void guestAction('reload', previous)
  else if (!changeSession) loadInGuest(id, url, transition)
  focusContent()
}

// Move the live page itself into Today. Keeping its ID preserves the
// Chromium history, scroll position, unsent forms and media playback.
export function separatePinned(tabId: ID, pageId?: ID) {
  organize('Separate Pinned Tab', (s) => {
    const background = separateSavedTab(s.data, tabId, s.spaceId, pageId)
    if (!background) return
    if (s.parked[tabId]) {
      s.parked[background] = s.parked[tabId]
      delete s.parked[tabId]
    }
    if (s.peekOwner === tabId) s.peekOwner = background
    selectInWindow(s, tabId)
  })
  focusContent()
}

export function replacePin(tabId: ID) {
  organize('Replace Pin with Current Page', (s) => {
    const tab = tabById(s.data, tabId)
    if (!tab || tab.pages.length !== 1) return
    const page = activePage(tab)
    if (page.home && page.home.url !== page.url) page.home = bookmark(page)
  })
}

export function resetTab(tabId: ID, pageId?: ID) {
  if (get().options.mode === 'browser') {
    void request('resetPins', { spaceId: get().spaceId, tabId, pageId }).catch(notifyError)
    return
  }
  const changes: { id: ID; url: string }[] = []
  update((s) => {
    const tab = tabById(s.data, tabId)
    if (!tab) return
    for (const page of tab.pages) {
      if ((pageId && pageId !== page.id) || !page.home || page.url === page.home.url) continue
      changes.push({ id: page.id, url: page.home.url })
      if (!s.awake[page.id]?.hasDocument || !liveViews.has(page.id)) resetPage(page)
    }
  })
  for (const change of changes) loadInGuest(change.id, change.url)
}

export async function openDocument(hint = '', options: Parameters<typeof openURL>[1] = {}) {
  const before = current()
  try {
    const file = await request('chooseDocument', hint)
    if (!file || current().profile.id !== before.profile.id) return
    if (options.replace && current().page?.id !== before.page?.id) return
    openURL(file.url, { ...options, title: file.title })
  } catch (error) {
    notifyError(error)
  }
}

// The destination may be outside the visible sidebar. The action
// addresses the row so it still works if the user moves it again.
export function backgroundNotice(id: ID, spaceId: ID) {
  const state = get()
  if (spaceId === state.spaceId && !state.layout.sidebarHidden) return
  showToast({
    message:
      spaceId === state.spaceId
        ? 'New Tab Created'
        : 'New Tab Created in ' + spaceById(state.data, spaceId).name,
    action: 'focus:' + id,
    click: 'keep',
  })
}

// Follow a short link once, as its first document commits. A redirect
// cannot grant permission to transfer a session or replay an address
// in another Profile. A selected, moved or edited row stays put.
export function routeBackgroundRedirect(s: BrowserState, pageId: ID, url: string) {
  const runtime = s.awake[pageId]
  const opening = runtime?.openingTab
  if (!opening?.routeRedirect || runtime.hasDocument || runtime.initialURL === url) return
  const { id, spaceId } = opening
  const target = routedSpace(s.data, url, spaceId)
  if (!target || target.id === spaceId || target.profileId !== runtime.profileId) return
  const tab = tabById(s.data, id)
  if (
    !tab?.unread ||
    tab.pages.length !== 1 ||
    tab.pages[0].id !== pageId ||
    !s.pendingTabs.includes(id) ||
    !s.data.spaces.some((space) => space.id === spaceId && space.today.includes(id)) ||
    s.editing?.id === id ||
    s.multi.includes(id) ||
    !moveItems(s.data, [id], { spaceId: target.id, zone: 'today' })
  )
    return
  delete tab.referrerId
  delete tab.pages[0].referrerPageId
  if (s.sidebarReveal?.id === id) delete s.sidebarReveal
  return { id, spaceId: target.id }
}

export function openURL(
  url: string,
  options: {
    background?: boolean
    backgroundLink?: 'direct' | 'follow'
    destination?: Position
    referrerId?: ID
    referrerPageId?: ID
    title?: string
    replace?: boolean
    page?: Page
    transition?: VisitKind
    axis?: Axis
    before?: boolean
    insertAt?: number
    suppressProfileWarning?: boolean
  } = {},
) {
  const state = get()
  const { tab, space, page } = current(state)
  if (!documentURL(url) && !internalURL(url)) {
    toast('This address can’t be opened.')
    return
  }
  const entry = webUIEntry(url)
  if (entry) {
    url = entry.url
    options.title = entry.title
    if (
      !options.replace &&
      !options.axis &&
      !options.background &&
      !options.destination &&
      state.options.mode !== 'little'
    ) {
      // Keep one utility tab per Space by default, with a separate subpage
      // history in each window. An explicit background or split open wins.
      const host = new URL(url).hostname
      for (const id of tabsIn(state.data, space)) {
        const existing = tabById(state.data, id)?.pages.find(
          (p) => p.url.startsWith('arc://' + host) && !!webUIEntry(p.url),
        )
        if (existing) {
          focusTab(id, existing.id)
          openWebUI(existing, url)
          return
        }
      }
    }
  }
  const virtual: Record<string, string> = {
    'arc://archive': 'archive',
    'arc://downloads': 'downloads',
    'arc://boosts': 'boosts',
  }
  if (virtual[url]) {
    showLibrary(virtual[url] as 'archive' | 'downloads' | 'boosts')
    return
  }
  if (url === 'arc://tasks') {
    const existing = Object.values(state.data.items).find(
      (item) =>
        item.kind === 'tab' &&
        item.pages.some((p) => p.url === url) &&
        tabsIn(state.data, space).includes(item.id),
    )
    if (existing) {
      focusTab(existing.id)
      return
    }
    options.title = 'Task Manager'
  }
  const nextHost = webURL(url)?.hostname
  const replacePinned =
    page?.home &&
    ((nextHost && nextHost !== webURL(page.url)?.hostname) ||
      ((localFile(url) || sourceURL(url) || url === 'about:blank') && url !== page.url))
  if (options.replace && !options.background && page && !replacePinned) {
    replacePage(page.id, url, options.title, options.transition)
    return
  }
  if (state.options.mode === 'little') {
    if (state.little) replacePage(state.little.id, url, options.title, options.transition)
    else
      update((s) => {
        hidePanel(s)
        s.little = pageFor(webDocumentURL(url), options.title)
        if (entry && entry.url !== s.little.url)
          s.webUIHistory[s.little.id] = {
            ...visitWebUI(undefined, entry, entry),
            profileId: space.profileId,
          }
      })
    return
  }
  const split = options.axis && tab
  if (split && tab.pages.length >= MAX_PANES) {
    toast('Cannot Add New Pane')
    return
  }
  const dest =
    state.options.mode === 'blank'
      ? { spaceId: space.id, zone: 'today' as const, index: options.destination?.index }
      : (options.destination ?? { spaceId: space.id, zone: 'today' })
  // Within a Profile, a promoted Peek keeps its running page. A new
  // Profile receives only the address and a fresh document identity.
  const promoting = !!options.page && options.page.id === state.peek?.id
  const changeProfile = promoting && spaceById(state.data, dest.spaceId).profileId !== space.profileId
  const created =
    options.page && !changeProfile ? { ...options.page } : pageFor(webDocumentURL(url), options.title)
  let addedId = ''
  organize(
    changeProfile ? irreversible : split ? 'Add Split View' : promoting ? 'Open Peek in Tab' : 'New Tab',
    (s) => {
      if (changeProfile) {
        if (
          s.peek?.id !== state.peek?.id ||
          s.peek?.url !== url ||
          !s.data.spaces.some(
            (next) =>
              next.id === dest.spaceId &&
              next.profileId === spaceById(state.data, dest.spaceId).profileId,
          )
        )
          return
        if (options.suppressProfileWarning) s.data.settings.warnBeforeProfileMove = false
      }
      if (!options.background || (s.spaceId === dest.spaceId && s.panel?.kind !== 'bar')) hidePanel(s)
      const target = spaceById(s.data, dest.spaceId)
      if (promoting) {
        s.peek = undefined
        s.peekOwner = undefined
        s.peekNew = undefined
      }
      const opener =
        options.referrerId &&
        !split &&
        dest.zone === 'today' &&
        tabsIn(s.data, target).includes(options.referrerId)
          ? options.referrerId
          : undefined
      const position =
        opener && dest.index === undefined
          ? {
              ...dest,
              index: nextLinkIndex(s.data, target, opener),
              groupId: tabById(s.data, opener)?.todayGroup?.id,
            }
          : dest
      const previous = s.selected[target.id] === undefined ? target.activeId : s.selected[target.id]
      const added = addTab(s.data, created, position, !options.background)
      if (entry && entry.url !== created.url)
        s.webUIHistory[created.id] = {
          ...visitWebUI(undefined, entry, entry),
          profileId: target.profileId,
        }
      if (options.transition && webURL(created.url)) {
        wake(s, created, target.profileId)
        s.awake[created.id].pendingVisit = { url: created.url, kind: options.transition }
      }
      if (!promoting && !split && position.zone === 'today' && webURL(created.url)) {
        wake(s, created, target.profileId)
        s.awake[created.id].openingTab = {
          id: added.id,
          spaceId: target.id,
          previous,
          routeRedirect: options.backgroundLink === 'follow',
        }
      }
      if (opener) {
        added.referrerId = opener
        const parent = tabById(s.data, opener)
        if (parent)
          added.pages[0].referrerPageId =
            parent.pages.find((p) => p.id === options.referrerPageId)?.id ?? parent.activePage
      }
      // A routed link may have no opener in the destination Space.
      // ⌘Return in the Command Bar and dropped links open as read.
      if (options.background && (opener || options.backgroundLink)) added.unread = true
      if (dest.zone === 'pinned') revealItem(s, added.id, dest.spaceId)
      addedId = added.id
      if (options.background) {
        queueBackgroundTabs(s, [added.id])
        if (!s.layout.sidebarHidden && s.spaceId === target.id && dest.zone !== 'favorites')
          s.sidebarReveal = { spaceId: target.id, id: added.id }
        wake(s, created, target.profileId)
        return
      }
      if (
        split &&
        options.axis &&
        combine(
          s.data,
          tab.id,
          added.id,
          options.axis,
          !!options.before,
          space.id,
          options.insertAt === undefined ? undefined : { kind: 'insert', index: options.insertAt },
        )
      ) {
        selectInWindow(s, spaceById(s.data, space.id).activeId, space.id)
      } else selectInWindow(s, added.id, target.id)
      s.editing = undefined
    },
  )
  if (options.background && addedId) backgroundNotice(addedId, dest.spaceId)
  else if (promoting && dest.folderId && addedId) pinNotice(addedId, dest)
  if (!options.background) focusContent()
}

export function peek(
  url: string,
  title?: string,
  sourceId?: ID,
  rect?: LinkMessage['rect'],
  child?: Page,
) {
  if (!documentURL(url) && !internalURL(url)) return
  update((s) => {
    hidePanel(s)
    s.library = undefined
    const entry = webUIEntry(url)
    s.peek = child ?? pageFor(webDocumentURL(url), title || entry?.title)
    if (entry && entry.url !== s.peek.url)
      s.webUIHistory[s.peek.id] = {
        ...visitWebUI(undefined, entry, entry),
        profileId: current(s).profile.id,
      }
    s.peekOwner = current(s).tab?.id
    s.peekNew = s.peek.id
    if (sourceId && rect) s.peekOrigins[s.peek.id] = { sourceId, rect }
    s.find = undefined
  })
  focusContent()
}

export function previewArchive(id: ID, source: HTMLElement) {
  const state = get()
  if (state.library !== 'archive' || state.libraryPreview) return
  const { profile } = current(state)
  const entry = state.data.archive.find((a) => a.id === id && a.profileId === profile.id)
  if (!entry) return
  const page = activePage(entry.tab)
  if (!documentURL(page.url) && !internalURL(page.url)) return
  // Following a link in the preview must leave the archive entry’s history alone.
  previewLibrary('archive', pageFor(page.url, page.title), source)
}

export function previewBoost(id: ID, source: HTMLElement) {
  const state = get()
  if (state.library !== 'boosts' || state.libraryPreview) return
  const { profile } = current(state)
  const boost = state.data.boosts.find((b) => b.id === id && b.profileId === profile.id)
  if (!boost) return
  if (!state.data.settings.boosts) return toast('Enable Boosts in Advanced Settings.')
  // A Boost addresses a host. Retain the origin of a matching secure or
  // local site (including its port), without revisiting a private path,
  // query or fragment or taking over the existing tab.
  const draftHost = boost.scriptDraft?.host ?? boost.styleDraft?.host
  const address = boost.cssOrigin || (boost.js ? boost.jsOrigin : undefined)
  const approved = address && secureWebOrigin(address)
  let origin: string | undefined =
    approved &&
    hostOf(approved) === boost.host &&
    (!draftHost || webURL(approved)?.hostname === draftHost)
      ? approved
      : undefined
  for (const space of state.data.spaces) {
    if (origin) break
    if (space.profileId !== profile.id) continue
    for (const tab of tabsIn(state.data, space)) {
      const match = tabById(state.data, tab)?.pages.find(
        (p) =>
          hostOf(p.url) === boost.host &&
          (!draftHost || webURL(p.url)?.hostname === draftHost) &&
          secureWebOrigin(p.url),
      )
      if (match) {
        origin = secureWebOrigin(match.url)
        break
      }
    }
  }
  const url = (origin ?? 'https://' + (draftHost ?? boost.host)) + '/'
  if (!webURL(url) || hostOf(url) !== boost.host) return
  previewLibrary('boosts', pageFor(url, boost.host), source, boost.id)
}

function previewLibrary(section: 'archive' | 'boosts', preview: Page, source: HTMLElement, boost?: ID) {
  if (!source.isConnected) return
  const { profile } = current()
  const { x, y, width, height } = source.getBoundingClientRect()
  update((s) => {
    hidePanel(s)
    if (s.peek && s.peekOwner) s.parked[s.peekOwner] = s.peek
    s.libraryPreview = {
      section,
      id: preview.id,
      spaceId: s.spaceId,
      profileId: profile.id,
      under: !s.peekOwner ? s.peek : undefined,
    }
    s.library = undefined
    s.peek = preview
    s.peekOwner = undefined
    s.peekNew = preview.id
    s.peekOrigins[preview.id] = { rect: { x, y, width, height } }
    s.find = undefined
    if (boost) s.panel = { kind: 'boost', id: boost }
  })
  if (!boost) focusContent()
}

let closing: ID | undefined

export function askClosePeek(reason: 'escape' | 'call') {
  const s = get()
  const id = s.peek?.id
  if (!id || closing === id) return
  if (s.awake[id]?.media?.call) reason = 'call'
  const wait = reason === 'call' ? 10_000 : 1_000
  const expires = performance.now() + wait
  update((s) => {
    s.peekClose = { id, reason, expires }
  })
  setTimeout(() => {
    if (get().peekClose?.expires === expires)
      update((s) => {
        s.peekClose = undefined
      })
  }, wait)
}

export async function closePeek(source: 'control' | 'backdrop' = 'control') {
  const s = get()
  const id = s.peek?.id
  if (!id || closing === id) return
  const waiting = s.peekClose?.id === id && s.peekClose.expires > performance.now()
  if (!waiting && s.awake[id]?.media?.call) return askClosePeek('call')
  if (waiting && source === 'backdrop' && s.peekClose?.reason === 'call') return
  closing = id
  if (!(await canLeave([id])) || get().peek?.id !== id) {
    if (closing === id) closing = undefined
    return
  }
  await animatePeek(id, true)
  if (closing === id) closing = undefined
  if (get().peek?.id !== id) return
  if (get().libraryPreview?.id === id) {
    update((s) => {
      if (s.libraryPreview?.id !== id) return
      const { under, section } = s.libraryPreview
      s.libraryPreview = undefined
      s.peek = under
      s.peekNew = undefined
      if (!under) syncPeeks(s, current(s).tab?.id)
      s.library = section
      s.find = undefined
      hidePanel(s)
    })
    return
  }
  organize('Close Peek', (s) => {
    if (s.peek) archiveTab(s.data, tabFor(s.peek), { spaceId: s.spaceId, zone: 'today' }, 'peek')
    s.peek = undefined
    s.peekOwner = undefined
    s.peekNew = undefined
    s.find = undefined
    hidePanel(s)
  })
  focusContent()
}

export async function promote(destination?: ID, axis?: Axis, folderId?: ID) {
  const state = get()
  const spaceId = destination ?? promotionSpace(state).id
  const page = state.peek ?? state.little
  if (!page) return
  if (state.options.mode === 'little') {
    present()
    void request('promoteLittle', { pageId: page.id, spaceId })
  } else {
    const target = state.data.spaces.find((space) => space.id === spaceId)
    if (!target) return
    const hasDestination = (s: typeof state) =>
      !folderId ||
      (s.data.items[folderId]?.kind === 'folder' && locate(s.data, folderId)?.spaceId === spaceId)
    if (!hasDestination(state) || closing === page.id) return
    let suppressProfileWarning = false
    if (current(state).profile.id !== target.profileId) {
      if (localFile(page.url)) return toast('Open this file again in the destination Profile.')
      const valid = () => {
        const next = get()
        const space = next.data.spaces.find((s) => s.id === spaceId)
        return (
          hasDestination(next) &&
          next.peek?.id === page.id &&
          next.peek.url === page.url &&
          next.awake[page.id]?.guestId === state.awake[page.id]?.guestId &&
          space?.profileId === target.profileId &&
          space.name === target.name &&
          (!!destination || promotionSpace(next).id === spaceId)
        )
      }
      closing = page.id
      try {
        const answer = await request('confirmProfileMove', { name: target.name, count: 1 })
        if (answer === 'cancel' || !valid() || !(await canLeave([page.id])) || !valid()) return
        suppressProfileWarning = answer === 'suppress'
      } catch (error) {
        notifyError(error)
        return
      } finally {
        if (closing === page.id) closing = undefined
      }
    }
    openURL(page.url, {
      page,
      suppressProfileWarning,
      destination: folderId ? { spaceId, zone: 'pinned', folderId } : { spaceId, zone: 'today' },
      axis,
      referrerId: state.peekOwner,
    })
  }
}

async function splitLink(url: string, sourceId?: ID, child?: Page) {
  const state = get()
  const { tab, primary } = current(state)
  // The split belongs to the underlying tab. Re-selecting that same tab
  // with the Peek attached would leave the new pane hidden by the card.
  if (sourceId && sourceId === state.peek?.id && tab && primary) {
    if (tab.pages.length >= MAX_PANES) return toast('Cannot Add New Pane')
    await closePeek()
    const after = current()
    if (
      after.page?.id !== primary.id ||
      after.tab?.id !== tab.id ||
      after.space.id !== state.spaceId ||
      after.primary?.url !== primary.url
    )
      return
    sourceId = primary.id
  }
  // An unfocused pane can invoke the same action from its context menu.
  // Leave the order, weights and stack direction of its siblings intact.
  const owner = current().tab
  const index = owner?.pages.findIndex((p) => p.id === sourceId) ?? -1
  openURL(url, {
    axis: owner && owner.pages.length > 1 ? owner.axis : 'horizontal',
    insertAt: index < 0 ? undefined : index + 1,
    page: child,
  })
}

export function handleLink(msg: LinkMessage | (Omit<LinkMessage, 'where'> & { where: 'check' })) {
  if (
    !webURL(msg.url) &&
    !(msg.where === 'foreground' && !msg.childPageId && sourceURL(msg.url)) &&
    !(msg.childPageId && msg.url === 'about:blank') &&
    !(msg.id === undefined && msg.where === 'foreground' && localFile(msg.url))
  )
    return
  const state = get()
  const { space, profile, page } = current(state)
  if (
    msg.email &&
    (state.options.mode !== 'browser' ||
      msg.spaceId !== space.id ||
      msg.email.profileId !== profile.id ||
      defaultHandler(profile, 'mailto')?.url !== msg.email.template)
  ) {
    toast('Your email settings changed. Open the link again.')
    return
  }
  const destination: Position = { spaceId: msg.spaceId ?? space.id, zone: 'today' }
  const sourceId =
    msg.id === undefined
      ? undefined
      : Object.keys(state.awake).find((id) => state.awake[id].guestId === msg.id)
  const source = sourceId ? pageById(state, sourceId) : page
  if (msg.id !== undefined && (!sourceId || !source)) return
  const pos = sourceId && findPage(state.data, sourceId)
  // A parked Peek is still a live opener. It has no row of its own.
  // Resolve its owner before creating the tab, even if a different
  // Profile has become active since the user opened the card.
  const parked =
    sourceId && !pos && state.peek?.id !== sourceId
      ? Object.keys(state.parked).find((id) => state.parked[id].id === sourceId)
      : undefined
  const referrerId = pos
    ? pos.tab.id
    : sourceId && state.peek?.id === sourceId
      ? state.peekOwner
      : parked
  const original = referrerId && locate(state.data, referrerId, space.id)
  if (original && !msg.spaceId) destination.spaceId = original.spaceId
  // Page links follow the first explicit rule. Ignore defaults for
  // external apps, requests for Little Arc and links from other windows.
  let backgroundLink: 'direct' | 'follow' | undefined
  if (
    msg.where === 'background' &&
    sourceId &&
    state.options.mode === 'browser' &&
    !msg.spaceId &&
    !msg.email &&
    (!msg.childPageId || msg.backgroundRoute)
  ) {
    const route = linkDestination(state.data, msg.url, false, destination.spaceId)
    const target = route && state.data.spaces.find((item) => item.id === route.target)
    const expected = msg.backgroundRoute
    if (
      expected &&
      expected !== 'link' &&
      (!target || target.id !== expected.spaceId || target.profileId !== expected.profileId)
    ) {
      toast('Your Air Traffic Control rules changed. Open the link again.')
      return
    }
    if (target && (!msg.childPageId || target.profileId === msg.childProfileId)) {
      destination.spaceId = target.id
    }
    backgroundLink = route === undefined ? 'follow' : 'direct'
  }
  if (msg.childPageId) {
    // Revalidate the exact session before committing a sidebar row.
    // The main process independently checks session and URL at adoption.
    const target =
      state.options.mode === 'blank'
        ? space
        : state.data.spaces.find((s) => s.id === destination.spaceId)
    if (
      !target ||
      target.profileId !== msg.childProfileId ||
      (sourceId && state.awake[sourceId].profileId !== msg.childProfileId)
    )
      return
  }
  // Pair a live Chromium child by the main process's fresh page id.
  // Simultaneous opens can have identical addresses or no address yet.
  const child = msg.childPageId ? { ...pageFor(msg.url), id: msg.childPageId } : undefined
  const where =
    msg.where === 'check' && source
      ? webURL(source.url)?.hostname === webURL(msg.url)?.hostname
        ? 'current'
        : 'peek'
      : msg.where
  switch (where) {
    case 'current':
      if (source) replacePage(source.id, msg.url)
      break
    case 'background':
      openURL(msg.url, {
        background: true,
        backgroundLink,
        destination,
        referrerId,
        referrerPageId: sourceId,
        page: child,
      })
      break
    case 'foreground':
      openURL(msg.url, {
        background: !!parked || (!!child && destination.spaceId !== space.id),
        destination,
        referrerId,
        referrerPageId: sourceId,
        page: child,
      })
      break
    case 'split': {
      if (pos && pos.tab.id !== current(state).tab?.id) return
      void splitLink(msg.url, sourceId, child)
      break
    }
    case 'peek':
      if (state.options.mode === 'little') openURL(msg.url)
      else if (child && (!sourceId || !pos || pos.tab.id !== current(state).tab?.id)) {
        // A tab may have become inactive before the IPC event arrived.
        // Never attach a native child over a different Profile's page.
        if (pos && original)
          openURL(msg.url, {
            background: true,
            destination,
            referrerId,
            referrerPageId: sourceId,
            page: child,
          })
      } else peek(msg.url, undefined, sourceId, msg.rect, child)
      break
    case 'little':
    case 'window':
    case 'private':
      void request('openWindow', {
        mode: where === 'little' ? 'little' : where === 'private' ? 'incognito' : 'browser',
        url: msg.url,
        profileId: profile.id,
        spaceId: space.id,
      })
      break
  }
}

async function canLeave(ids: ID[], tabs?: ID[]) {
  try {
    return await request('confirmPages', tabs ? { pages: ids, tabs } : ids)
  } catch (error) {
    notifyError(error)
    return false
  }
}

export async function canCloseTabs(ids: ID[]) {
  const s = get()
  const tabs = selectionContents(s.data, ids).filter((id) => tabById(s.data, id))
  const pages = tabs.flatMap((id) => {
    const tab = tabById(s.data, id)
    if (!tab) return []
    const peek = s.peekOwner === id ? s.peek : s.parked[id]
    return [...tab.pages.map((p) => p.id), ...(peek ? [peek.id] : [])]
  })
  if (!(await canLeave(pages, tabs))) return false
  const next = get()
  if (s.data === next.data && s.peek === next.peek && s.parked === next.parked) return true
  const currentTabs = selectionContents(next.data, ids).filter((id) => tabById(next.data, id))
  const approved = new Set(tabs)
  const approvedPages = new Set(pages)
  return (
    currentTabs.length === tabs.length &&
    currentTabs.every((id) => {
      if (!approved.has(id)) return false
      const peek = next.peekOwner === id ? next.peek : next.parked[id]
      return (
        (!peek || approvedPages.has(peek.id)) &&
        sameTabPages(tabById(s.data, id)!, tabById(next.data, id)!)
      )
    })
  )
}

function loadedInWindow(s: BrowserState, id: ID) {
  const tab = tabById(s.data, id)
  if (!tab || tab.sleeping) return false
  const page = activePage(tab)
  const guest = s.awake[page.id]
  return internalURL(page.url) || !!(guest && !guest.elsewhere)
}

function afterSingleClose(s: BrowserState, tab: Tab, at: number): ID | null {
  const { space } = current(s)
  const today = space.today
  if (at >= 0) {
    // Command-clicks form a run below their opener, in click order.
    // A nested link belongs to its direct opener, not to the root.
    const child = today.find((id) => linkFrom(tabById(s.data, id), tab))
    if (child) return child
    const parent = referrerRow(s.data, tab)
    if (
      parent &&
      parent !== tab.id &&
      tabsIn(s.data, space).includes(parent) &&
      loadedInWindow(s, parent)
    )
      return parent
  } else if (tab.pages.length > 1) return null

  const last = s.previousTabs[0]
  const previous = last?.spaceId === space.id ? last.id : undefined
  if (
    previous &&
    previous !== tab.id &&
    s.mru.includes(previous) &&
    tabsIn(s.data, space).includes(previous) &&
    loadedInWindow(s, previous)
  )
    return previous
  // An explicit empty selection prevents the workspace's shared fallback
  // from reopening an older tab or a pin in this window.
  return at < 0 ? null : (today[at - 1] ?? today[at + 1] ?? null)
}

export async function closeTabs(ids: ID[], remove = false, clearing = false, returnTo?: ID) {
  ids = selectionRoots(get().data, ids)
  if (!ids.length) return false
  const { spaceId } = get()
  if (!(await canCloseTabs(ids)) || get().spaceId !== spaceId) return false
  if (returnTo) {
    // A beforeunload prompt can outlive a sidebar edit in another
    // window. Only close this page if its opener is still reachable.
    const s = get()
    const { tab, page } = current(s)
    if (!page || tab?.id !== ids[0] || backToReferrer(s.data, page.id, spaceId)?.id !== returnTo)
      return false
  }
  return closeConfirmed(ids, spaceId, remove, clearing, { returnTo })
}

// Closing the folder itself would delete its tree. Send only the live
// tab IDs through the normal unload and pin-reset path, in one edit.
export async function closeFolderPins(id: ID) {
  const start = get()
  const { spaceId } = start
  const pins = (s: BrowserState) => openFolderPins(s.data, s.layout, spaceId, id, current(s).tab?.id)
  const ids = pins(start)
  if (!ids.length || !(await canCloseTabs(ids))) return
  const s = get()
  if (s.spaceId !== spaceId || current(s).profile.id !== current(start).profile.id) return
  // A Leave dialog may outlive a move to Today. Never archive a moved
  // pin or include a new tab that did not take part in the leave check.
  const remaining = new Set(pins(s))
  if (remaining.size !== ids.length || ids.some((key) => !remaining.has(key))) return
  closeConfirmed(ids, spaceId, false, false, { folder: true })
}

// A card belongs to its own Space. Recheck both the row and its action
// after any leave prompt, including a change from Close to Remove Pin.
export function cardCloseAction(item: Tab, zone: Position['zone'], selected?: ID) {
  if (zone === 'today') return 'archive'
  const page = activePage(item)
  const away = item.pages.length === 1 && page.home && page.url !== page.home.url
  return selected === item.id || away ? 'keep' : 'remove'
}

export async function closeCardTab(id: ID, pos: Position) {
  const start = get()
  const original = tabById(start.data, id)
  const owner = current({ ...start, spaceId: pos.spaceId })
  if (!original || owner.space.id !== pos.spaceId || start.library !== 'spaces') return
  const action = cardCloseAction(original, pos.zone, owner.tab?.id)
  if (!(await canCloseTabs([id]))) return
  const s = get()
  if (s.library !== 'spaces' || s.spaceId !== start.spaceId) return
  const at = locate(s.data, id, pos.spaceId)
  const now = tabById(s.data, id)
  const { space, tab } = current({ ...s, spaceId: pos.spaceId })
  if (
    !now ||
    at?.spaceId !== pos.spaceId ||
    at.folderId !== pos.folderId ||
    at.zone !== pos.zone ||
    space.profileId !== owner.space.profileId ||
    cardCloseAction(now, at.zone, tab?.id) !== action ||
    !sameTabPages(original, now)
  )
    return
  closeConfirmed([id], pos.spaceId, action === 'remove', false, { card: true })
}

const pendingClear = new Set<ID>()

// Clear on a Space card targets that Space even when it isn't the one
// behind the Library. Protect media, sharing, selections and tabs in other
// windows. Keep the current view behind the Library alive too.
export async function clearToday(spaceId: ID, card = false) {
  const start = get()
  const original = start.data.spaces.find((space) => space.id === spaceId)
  if (!original?.today.length || pendingClear.has(spaceId)) return
  pendingClear.add(spaceId)
  const eligible = async (ids: ID[]) => {
    const remote = await request('protectedTabs', 'otherWindows')
    const s = get()
    const space = s.data.spaces.find((space) => space.id === spaceId)
    if (
      !space ||
      space.profileId !== original.profileId ||
      s.spaceId !== start.spaceId ||
      (card && s.library !== 'spaces') ||
      (!card && current(s).tab?.id !== current(start).tab?.id)
    )
      return []
    const keep = protectedHere(s, card || s.multi.length > 0)
    for (const id of remote) keep.add(id)
    const listed = new Set(space.today)
    return ids.filter((id) => {
      if (keep.has(id) || !listed.has(id)) return false
      const before = tabById(start.data, id)
      const now = tabById(s.data, id)
      return before && now && sameTabPages(before, now)
    })
  }
  try {
    const ids = await eligible(original.today)
    if (!ids.length || !(await canCloseTabs(ids))) return
    // A leave prompt can remain open while another window selects,
    // moves, navigates or splits a tab. Never broaden the approved list.
    const approved = await eligible(ids)
    if (approved.length) closeConfirmed(approved, spaceId, false, true, { card })
  } catch (error) {
    notifyError(error)
  } finally {
    pendingClear.delete(spaceId)
  }
}

function closeConfirmed(
  ids: ID[],
  spaceId: ID,
  remove: boolean,
  clearing: boolean,
  { returnTo, card = false, folder = false }: { returnTo?: ID; card?: boolean; folder?: boolean } = {},
) {
  const active = current().tab?.id
  const affected = new Set(selectionContents(get().data, ids))
  const confirmedData = get().data
  const singleFolder = ids.length === 1 && confirmedData.items[ids[0]]?.kind === 'folder'
  let superseded = false
  organize(
    folder
      ? 'Close This Folder'
      : singleFolder
        ? 'Delete Folder'
        : clearing
          ? 'Clear Unpinned Tabs'
          : ids.length > 1
            ? 'Archive Tabs'
            : remove
              ? 'Remove Pin'
              : 'Close Tab',
    (s) => {
      // A revision conflict can replay this edit on a newer sidebar. A
      // confirmed batch must never follow a tab into a different Space.
      if (get().data !== confirmedData) {
        superseded = true
        return
      }
      const { tab, space, profile } = current(s)
      if (tab && ids.includes(tab.id) && !remove && !clearing && activePage(tab).home) {
        const pages = tab.pages.map((p) => ({ ...p, home: p.home ? { ...p.home } : undefined }))
        s.closedPins.unshift({
          id: tab.id,
          spaceId,
          profileId: profile.id,
          when: Date.now(),
          pages,
          activePage: tab.activePage,
        })
        if (s.closedPins.length > 50) s.closedPins.length = 50
      }
      const at = active ? space.today.indexOf(active) : -1
      const adjacent =
        at !== -1 && !clearing ? space.today.slice(at + 1).find((id) => !ids.includes(id)) : undefined
      const single = tab && ids.length === 1 && ids[0] === tab.id && !clearing && (at >= 0 || !remove)
      const openerPage = returnTo && single ? tab.pages[0].referrerPageId : undefined
      const fallback =
        returnTo ??
        (single
          ? afterSingleClose(s, tab, at)
          : (adjacent ??
            s.mru.find(
              (id) =>
                !affected.has(id) &&
                tabsIn(s.data, space).includes(id) &&
                !tabById(s.data, id)?.sleeping,
            )))
      const previousArchive = s.data.archive[0]?.id
      for (const id of ids.slice().reverse()) {
        const item = s.data.items[id]
        const tree = item?.kind === 'folder' && rememberFolder(s.data, id, spaceId, s.layout)
        if (remove && item?.kind === 'folder' && item.github) {
          const owner = s.data.spaces.find((sp) => sp.id === locate(s.data, id, spaceId)?.spaceId)
          if (owner)
            owner.previousGitHub = {
              profileId: owner.profileId,
              name: item.name,
              feed: { ...item.github },
              hiddenRepositories: item.hiddenRepositories?.slice(),
              hiddenPulls: item.hiddenPulls?.slice(),
            }
        }
        closeItem(s.data, id, spaceId, remove ? 'removed' : clearing ? 'cleared' : 'closed')
        if (tree && !s.data.items[id]) {
          // A large tree can take several milliseconds to close. Give the
          // structure priority over every child that was just archived.
          tree.when = Date.now()
          s.closedFolders.unshift(tree)
          if (s.closedFolders.length > 50) s.closedFolders.length = 50
        }
      }
      if (s.libraryDownload && previousArchive !== s.data.archive[0]?.id) s.libraryDownload = undefined
      if (!card) {
        s.multi = []
        s.editing = undefined
        if (s.panel?.kind !== 'switcher') hidePanel(s)
      }
      if (card && s.spaceId !== spaceId && ids.includes(s.selected[spaceId] ?? '')) {
        s.selected[spaceId] = spaceById(s.data, spaceId).activeId
      }
      if ((!card || !clearing) && active && (!s.data.items[active] || ids.includes(active))) {
        if (fallback === null) space.activeId = null
        const next = fallback && s.data.items[fallback] ? fallback : space.activeId
        selectInWindow(s, next)
        if (card) s.library = 'spaces'
        if (next) selectTab(s.data, next, spaceId, openerPage)
      }
      s.mru = s.mru.filter((id) => !affected.has(id))
      s.recentOrder = s.recentOrder.filter((id) => !affected.has(id))
      if (s.pendingTabs.length) s.pendingTabs = s.pendingTabs.filter((id) => !affected.has(id))
    },
  )
  if (superseded || (clearing && ids.some((id) => get().data.items[id]))) return false
  if (singleFolder && !get().data.items[ids[0]]) {
    const key = shortcutText('Mod+Z', get().platform === 'darwin')
    showToast({
      message: 'Folder deleted! Use ' + key + ' to undo.',
      deletedFolder: ids[0],
      click: 'dismiss',
    })
  } else if (clearing)
    toast(ids.length + ' tab' + (ids.length === 1 ? '' : 's') + ' archived', 'Undo', 'undo')
  if (!card) focusContent()
  return true
}

// Only remove the uncommitted tab that this window just created. A
// restored tab, a pin, an edited item or a split is never provisional.
export function finishDownloadNavigation(pageId: ID, guestId: number) {
  const view = liveViews.get(pageId)
  if (view && view.getWebContentsId() !== guestId) return
  const initial = get()
  const active = current(initial).page?.id === pageId
  const opening = initial.awake[pageId]?.openingTab
  let fallback: ID | null | undefined
  update((s) => {
    const runtime = s.awake[pageId]
    if (
      !runtime ||
      runtime.hasDocument ||
      runtime.resuming ||
      runtime.error ||
      runtime.elsewhere ||
      (runtime.guestId && runtime.guestId !== guestId)
    )
      return
    if (s.peek?.id === pageId && s.peek.url === runtime.initialURL) {
      s.peek = s.peekNew = s.peekOwner = undefined
      s.peekClose = undefined
      return
    }
    for (const [owner, peek] of Object.entries(s.parked)) {
      if (peek.id === pageId && peek.url === runtime.initialURL) {
        delete s.parked[owner]
        return
      }
    }
    if (!opening || runtime.openingTab?.id !== opening.id) return
    const { id, spaceId, previous } = opening
    const space = s.data.spaces.find((v) => v.id === spaceId)
    const tab = tabById(s.data, id)
    if (
      !space ||
      !tab ||
      tab.name ||
      tab.icon ||
      tab.pages.length !== 1 ||
      tab.pages[0].id !== pageId ||
      tab.pages[0].url !== runtime.initialURL ||
      tab.pages[0].home ||
      s.editing?.id === id ||
      s.drag
    )
      return
    const index = space.today.indexOf(id)
    if (index < 0) return
    const selected = (s.selected[spaceId] === undefined ? space.activeId : s.selected[spaceId]) === id
    space.today.splice(index, 1)
    forgetVisit(s.data, id)
    delete s.data.items[id]
    const valid = new Set(tabsIn(s.data, space))
    const available = (candidate: ID) => valid.has(candidate) && !tabById(s.data, candidate)?.sleeping
    const next = previous && !available(previous) ? (s.mru.find(available) ?? null) : previous
    // Chained downloads can resolve in either order. The next one must
    // return to the last real tab, never to this discarded placeholder.
    for (const other of Object.values(s.awake))
      if (other.openingTab?.previous === id) other.openingTab.previous = next
    fallback = next
    if (space.activeId === id) space.activeId = next
    if (selected) {
      if (s.spaceId === spaceId && !s.library) selectInWindow(s, next)
      else s.selected[spaceId] = next
    }
    if (s.sidebarReveal?.id === id) s.sidebarReveal = undefined
    if (s.toast?.action === 'focus:' + id) s.toast = undefined
    s.mru = s.mru.filter((item) => item !== id)
    s.recentOrder = s.recentOrder.filter((item) => item !== id)
  })
  if (get().awake[pageId]) return
  if (opening && fallback !== undefined && !get().data.items[opening.id])
    retireDownloadStep(initial.data, opening.id, fallback)
  if (active && !get().library) focusContent()
}

// Chromium has already accepted window.close(). A script can only
// close its own page, even when it now shares a Split View with a draft.
export function closeChildPage(pageId: ID) {
  const { data, spaceId, peek, parked, little } = get()
  if (little?.id === pageId) {
    void request('window', 'close')
    return
  }
  if (peek?.id === pageId) {
    void closePeek()
    return
  }
  const owner = Object.keys(parked).find((id) => parked[id]?.id === pageId)
  if (owner) {
    organize('Close Peek', (s) => {
      const child = s.parked[owner]
      const pos = locate(s.data, owner, spaceId)
      if (!child || child.id !== pageId || !pos) return
      archiveTab(s.data, tabFor(child), { spaceId: pos.spaceId, zone: 'today' }, 'peek')
      delete s.parked[owner]
    })
    return
  }
  const tab = findPage(data, pageId)?.tab
  const pos = tab && locate(data, tab.id, spaceId)
  if (!tab || !pos) return
  const active = current().tab?.id === tab.id
  const activePane = current().page?.id === pageId
  if (tab.pages.length === 1 && active) {
    void closeTabs([tab.id], false, false, backToReferrer(data, pageId, spaceId)?.id)
    return
  }
  // Leave another tab's selection, open field and keyboard focus alone.
  organize('Close Tab', (s) => {
    if (tab.pages.length > 1) separatePage(s.data, tab.id, pageId, pos.spaceId, true)
    else closeItem(s.data, tab.id, pos.spaceId)
  })
  if (activePane) focusContent()
}

export function closeCurrent() {
  const state = get()
  if (state.panel) {
    present()
    return
  }
  if (state.library) {
    showLibrary()
    return
  }
  if (state.options.mode === 'little' || state.options.mode === 'settings') {
    void request('window', 'close')
    return
  }
  if (state.peek) {
    closePeek()
    return
  }
  if (state.instant?.active && state.instant.spaceId === state.spaceId) {
    cancelInstant()
    return
  }
  const { tab, profile } = current()
  if (state.multi.length) {
    // Apply Close to each tab in its own zone. A Today row must never
    // turn the same keystroke into Remove Pin for its neighbors.
    const tabs = selectionContents(state.data, state.multi).filter((id) => tabById(state.data, id))
    if (tabs.length) void closeTabs(tabs)
    else
      update((s) => {
        s.multi = []
      })
  } else if (
    tab &&
    profile.favorites.includes(tab.id) &&
    !tab.pages.some((p) => state.awake[p.id]?.audible)
  ) {
    // A silent Favorite stays loaded, including its form fields, timers
    // and scroll position. An away page goes home behind its successor.
    update((s) => {
      const { space } = current(s)
      const candidates = new Set(tabsIn(s.data, space))
      const next = s.previousTabs.find(
        ({ id }) =>
          id && id !== tab.id && s.mru.includes(id) && candidates.has(id) && loadedInWindow(s, id),
      )?.id
      s.mru = s.mru.filter((id) => id !== tab.id)
      selectInWindow(s, next ?? null)
      if (next) selectTab(s.data, next, space.id)
      else space.activeId = null
    })
    if (tab.pages.some((p) => p.home && p.url !== p.home.url)) resetTab(tab.id)
    focusContent()
  } else if (tab && tab.pages.length > 1 && !activePage(tab).home) separate(tab.id, tab.activePage, true)
  else if (tab) closeTabs([tab.id])
  else void request('window', 'close')
}

function showRestoredFolder(s: BrowserState, id: ID, spaceId: ID, expand = false) {
  const pos = locate(s.data, id, spaceId)
  if (s.data.items[id]?.kind !== 'folder' || pos?.spaceId !== spaceId) return
  const active =
    s.selected[spaceId] === undefined ? spaceById(s.data, spaceId).activeId : s.selected[spaceId]
  hidePanel(s)
  s.data.lastSpaceId = spaceId
  selectInWindow(s, active, spaceId)
  revealItem(s, id, spaceId)
  if (expand) s.layout.folders[id] = true
}

export async function restoreEntry(entryId?: ID, requested?: 'little') {
  const state = get()
  const profile = current().profile.id
  const entry = entryId
    ? state.data.archive.find((a) => a.id === entryId && a.profileId === profile)
    : state.data.archive.find((a) => a.profileId === profile && a.reason !== 'little')
  const pin = !entryId && state.closedPins.find((row) => row.profileId === profile)
  const folder = !entryId && state.closedFolders.find((tree) => tree.profileId === profile)
  const list = entryId
    ? state.data.archiveFolders?.find((row) => row.id === entryId && row.profileId === profile)
    : archivedFolderToReopen(state.data, profile, entry)
  if (list && (!pin || list.when > pin.when) && (!folder || list.when > folder.when)) {
    let destination: ID | undefined
    organize('Restore Folder', (s) => {
      destination = restoreArchivedFolder(s.data, list.id, profile, !!entryId)
      if (destination && !entryId) showRestoredFolder(s, list.id, destination)
    })
    if (!destination) return toast('Unable to restore this folder.')
    if (!entryId) return focusContent()
    const space = spaceById(get().data, destination)
    showToast({
      message: 'Folder restored to ' + space.name + '. Click to view.',
      restored: list.id,
      action: () => {
        update((s) => showRestoredFolder(s, list.id, space.id, true))
        focusContent()
      },
    })
    return
  }
  if (folder && (!entry || folder.when >= entry.when) && (!pin || folder.when >= pin.when)) {
    organize('Restore Folder', (s) => {
      const id = reopenFolder(s.data, folder)
      if (!id) return
      s.closedFolders = s.closedFolders.filter((tree) => tree.folders[0].id !== id)
      Object.assign(s.layout.folders, folder.expanded)
      showRestoredFolder(s, id, folder.from.spaceId)
    })
    focusContent()
    return
  }
  if (pin && (!entry || pin.when >= entry.when)) {
    organize('Reopen Pinned Tab', (s) => {
      const tab = tabById(s.data, pin.id)
      const pos = locate(s.data, pin.id, pin.spaceId)
      if (!tab || !pos || !tab.sleeping) return
      tab.pages = pin.pages.map((p) => ({ ...p, home: p.home && { ...p.home } }))
      hidePanel(s)
      selectTab(s.data, pin.id, pos.spaceId, pin.activePage)
      selectInWindow(s, pin.id, pos.spaceId)
      revealItem(s, pin.id, pos.spaceId)
    })
    focusContent()
    return
  }
  if (!entry) {
    toast('No recently archived tabs.')
    return
  }
  const restorePeek = entry.reason === 'peek' && !entryId
  const pointer = restorePeek ? await request('pointer', undefined).catch(() => undefined) : undefined
  if (
    restorePeek &&
    (current().profile.id !== profile || !get().data.archive.some((a) => a.id === entry.id))
  )
    return
  const address = activePage(entry.tab).url
  const route = linkDestination(state.data, address, false, state.spaceId)?.target
  // Little Arc can host a single document. Keep a split together in its
  // Space so restoring one URL never silently discards adjacent panes.
  if (requested === 'little' && !littleArchivePage(entry)) return toast('Unable to restore this tab.')
  if (
    entryId &&
    entry.tab.pages.length === 1 &&
    (requested === 'little' || restoreInLittle(state.data, address, profile))
  ) {
    try {
      const window = await request('restoreLittle', entryId)
      if (window === null) return toast('Unable to restore this tab.')
      showToast({
        message: 'Tab restored to Little Arc. Click to view.',
        waitForFocus: true,
        action: () => {
          void request('focusRestoredLittle', window)
            .then((focused) => {
              if (!focused) toast('That Little Arc window has closed.')
            })
            .catch(notifyError)
        },
      })
    } catch (error) {
      notifyError(error)
    }
    return
  }
  const target = state.data.spaces.find(
    (space) => space.id === (route === 'current' ? state.spaceId : route),
  )
  const crossing = entryId && target && target.profileId !== profile ? target : undefined
  const valid = () => {
    const next = get()
    return (
      current(next).profile.id === profile &&
      next.data.archive.find((a) => a.id === entry.id) === entry &&
      (!crossing ||
        (linkDestination(next.data, address, false, next.spaceId)?.target === crossing.id &&
          next.data.spaces.some(
            (space) =>
              space.id === crossing.id &&
              space.profileId === crossing.profileId &&
              space.name === crossing.name,
          )))
    )
  }
  let suppress = false
  if (crossing) {
    if (entry.tab.pages.some((page) => !webURL(page.url)))
      return toast('Open local pages again in the destination Profile.')
    try {
      const choice = await request('confirmProfileMove', { name: crossing.name, count: 1 })
      if (choice === 'cancel' || !valid()) return
      suppress = choice === 'suppress'
    } catch (error) {
      notifyError(error)
      return
    }
  }
  let restored: ID | undefined
  organize(crossing ? irreversible : 'Restore Tab', (s) => {
    if (!valid()) return
    hidePanel(s)
    if (restorePeek) {
      s.data.archive = readArchive(s.data).filter((a) => a.id !== entry.id)
      s.peek = activePage(entry.tab)
      s.peekOwner = current(s).tab?.id
      s.peekNew = s.peek.id
      if (pointer)
        s.peekOrigins[s.peek.id] = {
          rect: {
            x: Math.min(innerWidth, Math.max(0, pointer.x)),
            y: Math.min(innerHeight, Math.max(0, pointer.y)),
            width: 1,
            height: 1,
          },
        }
    } else {
      const id = restore(
        s.data,
        entry.id,
        crossing || target?.profileId === profile ? target?.id : undefined,
        entryId ? 'library' : 'reopen',
        crossing?.profileId,
      )
      if (id && suppress) s.data.settings.warnBeforeProfileMove = false
      if (entryId) restored = id
      else if (id) selectInWindow(s, id, s.data.lastSpaceId)
    }
  })
  if (!entryId) return focusContent()
  const id = restored
  const { data } = get()
  const pos = id && locate(data, id, entry.from.spaceId)
  if (!id || !pos) return toast('Unable to restore this tab.')
  const space = spaceById(data, pos.spaceId)
  showToast({
    message: 'Tab restored to ' + space.name + '. Click to view.',
    restored: id,
    action: () => focusTab(id, undefined, pos.spaceId, 'command'),
  })
}

export function revealItem(s: BrowserState, id: ID, preferred = s.spaceId) {
  let pos = locate(s.data, id, preferred)
  if (!pos || pos.zone !== 'pinned') return
  s.layout.collapsed[pos.spaceId] = false
  while (pos?.folderId) {
    s.layout.folders[pos.folderId] = true
    pos = locate(s.data, pos.folderId, preferred)
  }
}

export function copyNavigation(source: ID, copy: ID) {
  const { data, spaceId } = get()
  const a = locate(data, source, spaceId),
    b = locate(data, copy, spaceId)
  if (!a || !b) return
  const profileId = spaceById(data, a.spaceId).profileId
  if (profileId !== spaceById(data, b.spaceId).profileId) return
  const gather = (id: ID) => descendants(data, [id]).flatMap((item) => tabById(data, item)?.pages ?? [])
  const originals = gather(source)
  const copies = gather(copy)
  if (originals.length !== copies.length) return
  const pages = originals.flatMap((p, i) =>
    p.url === copies[i].url && webURL(p.url) ? [{ from: p.id, to: copies[i].id }] : [],
  )
  if (pages.length) void request('cloneHistory', { profileId, pages }).catch(notifyError)
}

// A Profile move can be declined or superseded while a sheet is open.
// Read the committed name and placement, including the innermost folder.
export function pinNotice(id: ID, destination: Position) {
  const { data } = get()
  const { spaceId, zone, folderId } = destination
  const actual = locate(data, id, spaceId)
  if (actual?.spaceId !== spaceId || actual.zone !== zone || actual.folderId !== folderId) return
  if (folderId) {
    const folder = data.items[folderId]
    if (folder?.kind === 'folder') toast('Pinned to “' + folder.name + '”')
    return
  }
  const name = spaceById(data, spaceId).name
  toast(zone === 'pinned' ? 'Pinned Tab to “' + name + '”' : 'Un-Pinned Tab from “' + name + '”')
}

export function pin(tab: Tab, spaceId = get().spaceId, announce = false) {
  const unpin = !!activePage(tab).home
  let moved = false
  organize(
    unpin ? 'Unpin Tab' : 'Pin Tab',
    (s) => {
      moved = togglePin(s.data, tab.id, spaceId)
      if (moved) revealItem(s, tab.id, spaceId)
    },
    [tab.id],
  )
  if (announce && moved) pinNotice(tab.id, { spaceId, zone: unpin ? 'today' : 'pinned' })
}

export function pinSelection() {
  const { data, spaceId, multi, options, peek } = get()
  if (options.mode !== 'browser' || peek) return
  const selection = selectionPins(data, spaceId, multi)
  if (!selection) return
  const pin = selection.action === 'pin'
  organize(
    pin ? 'Pin Tabs' : 'Unpin Tabs',
    (s) => {
      if (!moveItems(s.data, selection.ids, { spaceId, zone: pin ? 'pinned' : 'today' })) return
      if (pin) revealItem(s, selection.ids[0], spaceId)
      s.multi = []
      s.multiAnchor = undefined
    },
    selection.ids,
  )
}

// The destination and all affected documents must still be the ones
// the user agreed to move, including a Peek parked on a selected tab.
export async function approveProfileMove(ids: ID[], name: string, destination?: 'profile') {
  const before = get()
  const origin = before.spaceId
  const roots = selectionRoots(before.data, ids)
  const sources = roots.map((id) => locate(before.data, id, origin))
  const tree = selectionContents(before.data, roots)
  const tabs = tree.flatMap((id) => tabById(before.data, id) ?? [])
  const pages = tabs.flatMap((tab) => {
    const peek = before.peekOwner === tab.id ? before.peek : before.parked[tab.id]
    return [...tab.pages, ...(peek ? [peek] : [])]
  })
  if (pages.some((page) => localFile(page.url) || (page.home && localFile(page.home.url)))) {
    toast('Open this file again in the destination Profile.')
    return
  }
  const valid = () => {
    const now = get()
    if (
      now.spaceId !== origin ||
      roots.some((id, i) => {
        const pos = locate(now.data, id, origin),
          old = sources[i]
        return (
          !pos ||
          !old ||
          pos.spaceId !== old.spaceId ||
          pos.zone !== old.zone ||
          pos.folderId !== old.folderId ||
          spaceById(now.data, pos.spaceId).profileId !== spaceById(before.data, old.spaceId).profileId
        )
      })
    )
      return false
    const current = selectionContents(now.data, roots)
    if (current.length !== tree.length || tree.some((id, i) => current[i] !== id)) return false
    return (
      tabs.every((tab) => {
        const live = tabById(now.data, tab.id)
        if (
          !live ||
          live.pages.length !== tab.pages.length ||
          tab.pages.some((page, i) => live.pages[i].id !== page.id || live.pages[i].url !== page.url)
        )
          return false
        const peek = now.peekOwner === tab.id ? now.peek : now.parked[tab.id]
        const old = before.peekOwner === tab.id ? before.peek : before.parked[tab.id]
        return peek?.id === old?.id && peek?.url === old?.url
      }) && pages.every((p) => now.awake[p.id]?.guestId === before.awake[p.id]?.guestId)
    )
  }
  if (!tabs.length) return { valid, skip: false }
  try {
    const choice = await request('confirmProfileMove', { name, count: tabs.length, destination })
    if (choice !== 'cancel' && valid() && (await canCloseTabs(roots)) && valid())
      return { valid, skip: choice === 'suppress' }
  } catch (error) {
    notifyError(error)
  }
  return undefined
}

export async function moveTo(ids: ID[], dest: Position, follow = false, reveal = true) {
  const { data, spaceId } = get()
  const target = data.spaces.find((s) => s.id === dest.spaceId)
  if (!target) return
  const changesProfile = ids.some((id) => {
    const from = locate(data, id, spaceId)
    return from && spaceById(data, from.spaceId).profileId !== target.profileId
  })
  const fromLibrary = get().library === 'spaces' && !follow
  const approval = changesProfile ? await approveProfileMove(ids, target.name) : undefined
  if (changesProfile && !approval) return
  if (fromLibrary && (get().library !== 'spaces' || (!approval && get().data !== data))) return
  const active = follow && ids.length === 1 && tabById(data, ids[0]) ? ids[0] : current().tab?.id
  let moved = false
  organize(
    changesProfile
      ? irreversible
      : dest.zone === 'favorites'
        ? 'Favorite Tab'
        : ids.length === 1 && locate(data, ids[0], spaceId)?.zone === 'favorites'
          ? 'Unfavorite Tab'
          : ids.length > 1
            ? 'Move Items'
            : 'Move Tab',
    (s) => {
      if (fromLibrary && !approval && get().data !== data) return
      const currentTarget = s.data.spaces.find((sp) => sp.id === dest.spaceId)
      if (
        !currentTarget ||
        currentTarget.profileId !== target.profileId ||
        (approval && (currentTarget.name !== target.name || !approval.valid()))
      )
        return
      moved = moveItems(s.data, ids, dest, reveal)
      if (!moved) return
      if (approval?.skip) s.data.settings.warnBeforeProfileMove = false
      if (reveal && dest.zone === 'pinned' && ids.length) revealItem(s, ids[0], dest.spaceId)
      if (active && ids.includes(active) && (dest.spaceId === s.spaceId || follow)) {
        if (dest.spaceId !== s.spaceId) {
          s.selected[s.spaceId] = null
          spaceById(s.data, s.spaceId).activeId = null
        }
        selectTab(s.data, active, dest.spaceId)
        if (!fromLibrary) selectInWindow(s, active, dest.spaceId)
        if (!reveal && dest.zone === 'pinned' && !dest.folderId && !target.pinned.includes(active))
          s.concealedPin = active
      }
      s.multi = []
      hidePanel(s)
    },
    ids,
  )
  if (!moved)
    toast(dest.zone === 'favorites' ? 'You can keep up to 12 Favorites.' : 'Can’t move that item here.')
  return moved
}

export function joinTabs(
  targetId: ID,
  sourceId: ID,
  axis: Axis,
  before = false,
  placement?: import('../../shared/splitDrop').Placement,
  pageId?: ID,
) {
  let combined = false
  organize('Add Split View', (s) => {
    combined = combine(s.data, targetId, sourceId, axis, before, s.spaceId, placement)
    if (combined) {
      const id = current(s).space.activeId
      const combinedTab = tabById(s.data, id)
      if (pageId && combinedTab) changeActivePage(s, combinedTab, pageId)
      selectInWindow(s, id)
    }
    hidePanel(s)
  })
  if (!combined) toast('Select up to four tabs in the same Space.')
  else focusContent()
}

export async function separate(tabId: ID, pageId?: ID, close = false) {
  if (close && pageId && !(await canLeave([pageId]))) return
  if (!tabById(get().data, tabId)?.pages.some((page) => !pageId || page.id === pageId)) return
  organize(close ? 'Close Split Pane' : 'Separate Split View', (s) => {
    if (pageId) separatePage(s.data, tabId, pageId, s.spaceId, close)
    else splitApart(s.data, tabId, s.spaceId)
    selectInWindow(s, current(s).space.activeId)
  })
}

export function editItem(id: ID, space = false, fresh = false) {
  if (!space && locate(get().data, id, get().spaceId)?.zone === 'favorites') {
    present(
      { kind: 'renameFavorite', id },
      document.querySelector('.favorite[data-item="' + CSS.escape(id) + '"]'),
    )
    return
  }
  update((s) => {
    hidePanel(s)
    s.editing = { id, space, fresh }
  })
}

export function changeActivePage(s: BrowserState, tab: Tab, pageId: ID) {
  if (tab.activePage !== pageId && tab.pages.some((p) => p.id === pageId)) {
    tab.activePage = pageId
    s.find = undefined
  }
}
