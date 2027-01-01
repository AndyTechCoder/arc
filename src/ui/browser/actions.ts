import { isSwitchFind, switchFind } from '../setup/switchFind'
import { shortcutCode } from '../../shared/shortcutCode'
import { saveArticle, showArticles } from './articles'
import { visualBoost } from './boost'
import { editableBoost, activeBoost, originalBoostEdits } from '../../shared/boost'
import { selectedPages } from '../../shared/sidebarSelection'
import { setFolderOpen } from '../../shared/folderListing'
import { defaultZoom, pageZoom, setPageZoom, zoomLabel } from '../../shared/pageZoom'
import { requestedZoom } from '../../shared/extensionZoom'
import { resetPinch } from './nativePage'
import { noticeFrame } from '../webui/noticeSearch'
import { settingsURL } from '../../shared/browserSettings'
import { extensionsURL, webUIEntry } from '../../shared/webUI'
import { exportFile } from '../setup/Import'
import { importEasels } from '../tools/importEasels'
import { exportNotes } from '../tools/exportNotes'
import { joinMeeting } from '../sidebar/liveCalendar'
import { shareQuote } from './quote'
import { openFind, findSelection, findInPage, stopFind } from './FindBar'
import { openControl, toggleDeveloper, releaseControl } from './site'
import {
  actionFor,
  exitShortcut,
  keyStroke,
  keyFor,
  switcherModifier,
  commandForBinding,
  creationURL,
  documentURLs,
} from '../../shared/commands'
import { expandedWeights, movePane } from '../../shared/splitLayout'
import { recentTabs, switcherIndex } from '../../shared/switcher'
import type { ID, Page, Position, Tab } from '../../shared/types'
import {
  activePage,
  hasArchive,
  hiddenSpaceHeader,
  duplicate,
  locate,
  makeFolder,
  selectionRoots,
  MAX_PANES,
  tabById,
  tabsIn,
  uid,
} from '../../shared/workspace'
import { localFile } from '../../shared/localFile'
import { asAddress, cleanURL, hostOf, markdownLink, webURL, documentURL } from '../../shared/urls'
import {
  cancelInstant,
  current,
  queueBackgroundTabs,
  dismiss,
  get,
  followsSpace,
  hidePanel,
  isMac,
  usesToolbar,
  liveViews,
  notifyError,
  organize,
  pageAddress,
  pageById,
  patchWorkspace,
  present,
  request,
  libraryDestination,
  showLibrary,
  toast,
  showToast,
  undo,
  update,
  type LibrarySection,
} from '../store'
import {
  closeCurrent,
  changeActivePage,
  editItem,
  revealItem,
  copyNavigation,
  closePeek,
  closeTabs,
  clearToday,
  cycleTab,
  visitTab,
  focusContent,
  focusSpace,
  focusTab,
  guestAction,
  leavePlayer,
  moveSpace,
  moveTo,
  openBar,
  openURL,
  openDocument,
  pin,
  pinSelection,
  promote,
  resetTab,
  replacePin,
  restoreEntry,
  separate,
} from './navigation'

export function settings(section = 'Account') {
  dismiss()
  if (get().options.mode === 'settings')
    update((s) => {
      s.settingsSection = section
    })
  else {
    // The Settings window is reused even after switching Spaces. Carry
    // the Profile that opened this sheet with the destination.
    if (section === 'Advanced/Languages' && get().options.mode !== 'incognito') {
      const { status, profile } = current()
      section += '/' + (status?.profileId ?? profile.id)
    }
    void request('openWindow', { mode: 'settings', section })
  }
}

export function library(section: LibrarySection) {
  const mode = get().options.mode
  if (section === 'history' && mode === 'little') {
    openURL('arc://history')
    return
  }
  if (mode === 'little' || mode === 'settings' || (mode === 'incognito' && section === 'history')) {
    void request('command', { id: section })
    return
  }
  if (section === 'history' || section === 'extensions' || section === 'tasks') {
    openURL('arc://' + section)
    return
  }
  showLibrary(get().library === section ? undefined : section)
}

export async function copyText(text: string, message = 'Copied Current URL', shareURL?: string) {
  if (!text) return false
  try {
    await request('clipboard', { text, link: shareURL === text })
    toast(message, undefined, undefined, shareURL)
    return true
  } catch (error) {
    notifyError(error)
    return false
  }
}

export async function openDesktopLink(text: string, active: () => boolean = () => true) {
  const outcome = await request('openTypedLink', text)
  if (!active()) return false
  if (outcome === 'changed') toast('The default app changed. Review the link again.')
  else if (outcome === 'missing')
    toast('No app is set to open ' + text.split(':', 1)[0].toLowerCase() + ' links.')
  else if (outcome === 'failed') toast('This link can’t be opened.')
  return outcome === 'opened'
}

export const projectURL = 'https://github.com/AndyTechCoder/arc'
export async function shareLink(address: string, anchor?: { x: number; y: number }) {
  if (!webURL(address)) return
  const url = cleanURL(address)
  const page = document
    .querySelector('.page-frame.visible.active .web-container')
    ?.getBoundingClientRect()
  const point =
    anchor ?? (page ? { x: page.x + page.width / 2, y: page.top } : { x: innerWidth / 2, y: 42 })
  if (isMac()) return request('share', { url, point })
  const result = await request('menu', {
    point,
    items: [
      { id: 'copy', label: 'Copy Link' },
      { id: 'email', label: 'Email Link…' },
    ],
  })
  if (result === 'copy') void copyText(url)
  if (result === 'email') await openDesktopLink('mailto:?body=' + encodeURIComponent(url))
}

export async function copyPages(pages: Page[], mode = 'copy') {
  if (!pages.length || (mode === 'quote' && pages.length !== 1)) return
  const local = pages.some((p) => localFile(p.url))
  if (local) {
    const selected = await Promise.all(
      pages.map(async (p) => {
        if (!localFile(p.url)) return p
        const url = await request('documentLocation', p.url).catch(() => null)
        return url ? { ...p, url } : null
      }),
    )
    if (selected.some((p) => !p)) {
      toast('This file is no longer available.')
      return false
    }
    pages = selected.filter((p): p is Page => !!p)
    if (mode === 'quote') mode = 'copy'
  }
  if (mode === 'quote') return shareQuote(pages[0])
  const links = pages.map((p) => {
    const url = pageAddress(p)
    return mode === 'copy' ? cleanURL(url) : markdownLink({ ...p, url })
  })
  const single = pages.length === 1
  const type = mode === 'markdown' ? ' as Markdown' : ''
  const label = single
    ? type
      ? 'Copied URL' + type
      : 'Copied Current URL'
    : 'Copied ' + pages.length + ' URLs' + type
  return copyText(links.join('\n'), label, !local && single && mode === 'copy' ? links[0] : undefined)
}

export function createFolder(position?: Position, ids = get().multi, name?: string) {
  const spaceId = get().spaceId
  organize('New Folder', (s) => {
    hidePanel(s)
    const id = makeFolder(s.data, position ?? { spaceId, zone: 'pinned' }, name, ids)
    if (id) {
      revealItem(s, id)
      if (!name) s.editing = { id, fresh: true }
    }
    s.multi = []
  })
}

export function duplicateTab(id: ID, inSplit = false) {
  const source = locate(get().data, id, get().spaceId)
  if (!source) return
  if (inSplit) {
    const tab = tabById(get().data, id)
    if (!tab) return
    focusTab(id)
    openURL(activePage(tab).url, { axis: 'horizontal' })
  } else duplicateItems([id])
}

export function duplicateItems(ids: ID[], focusPane?: number) {
  const copies = new Map<ID, ID>()
  organize(ids.length === 1 ? 'Duplicate Tab' : 'Duplicate Items', (s) => {
    copies.clear()
    for (const id of selectionRoots(s.data, ids)) {
      const pos = locate(s.data, id, s.spaceId)
      if (!pos) continue
      const copy = duplicate(
        s.data,
        id,
        pos.zone === 'favorites' ? { spaceId: s.spaceId, zone: 'today' } : undefined,
      )
      if (copy) copies.set(id, copy)
    }
    const tabs = [...copies.values()].filter((id) => tabById(s.data, id))
    if (tabs.length) queueBackgroundTabs(s, tabs)
    // Duplicating a sidebar item must not change which page owns focus.
    hidePanel(s)
  })
  for (const [original, copy] of copies) copyNavigation(original, copy)
  // ⌘⇧-click on Reload visits the corresponding pane in the new tab.
  // Queue its independent Back list before mounting the first document.
  if (focusPane !== undefined && ids.length === 1) {
    const copy = tabById(get().data, copies.get(ids[0]))
    if (copy) focusTab(copy.id, copy.pages[focusPane]?.id)
  }
}

export function makeDocument(type: 'note' | 'easel', split = false) {
  const provider = current().profile.noteProvider
  if (type === 'note' && provider) {
    return openURL(documentURLs[provider], { axis: split ? 'horizontal' : undefined })
  }
  const id = uid()
  const title = type === 'note' ? 'Untitled Note' : 'Untitled Easel'
  const base = { id, title, profileId: current().profile.id, updated: Date.now() }
  patchWorkspace((data) => {
    data.docs[id] =
      type === 'note'
        ? { ...base, type, body: '' }
        : { ...base, type, created: base.updated, objects: [] }
  })
  openURL('arc://' + type + '/' + id, {
    title,
    axis: split ? 'horizontal' : undefined,
    destination: { spaceId: get().spaceId, zone: type === 'easel' ? 'today' : 'pinned' },
  })
}

export function shareBoost(id?: ID) {
  const s = get()
  const { profile, page } = current(s)
  if (s.options.mode !== 'browser' || !s.data.settings.boosts)
    return toast('Open a regular window with Boosts enabled to share a Boost.')
  const item = id
    ? s.data.boosts.find((v) => v.id === id && v.profileId === profile.id)
    : page && activeBoost(s.data, profile.id, page.url)
  if (!item) return toast('Open a website with an active Boost.')
  present({ kind: 'shareBoost', id: item.id })
}

export function editBoost(id?: ID) {
  const { profile, page } = current()
  if (!get().data.settings.boosts) {
    toast('Enable Boosts in Advanced Settings.')
    return
  }
  if (!page || !webURL(page.url)) {
    toast('Open a website to create a Boost.')
    return
  }
  const host = hostOf(page.url)
  const existing = editableBoost(get().data, profile.id, host, id)
  if (id && !existing) {
    toast('That Boost is no longer available on this page.')
    return
  }
  const boostId = existing?.id ?? uid()
  if (!existing)
    patchWorkspace((data) => {
      data.boosts.push({
        id: boostId,
        profileId: profile.id,
        host,
        name: 'My Boost',
        enabled: true,
        ...originalBoostEdits(),
      })
    })
  present({ kind: 'boost', id: boostId, fresh: !existing })
}

export function zoom(delta: number) {
  const { page, profile, status } = current()
  if (!page || !documentURL(page.url) || status?.tabZoom?.mode === 'disabled') return
  const view = liveViews.get(page.id)
  const url = webURL(page.url)
  const now = requestedZoom(status?.tabZoom, profile, page, visualBoost(get(), profile.id, page))
  const level = pageZoom(now, delta, url ? defaultZoom(profile) : 1)
  update((s) => {
    const p = pageById(s, page.id)
    if (!p) return
    const local = s.awake[page.id]?.tabZoom
    if (local) {
      local.factor = level
      return
    }
    p.zoom = level
    if (url) setPageZoom(current(s).profile, url, level, visualBoost(s, profile.id, p))
  })
  if (!status?.tabZoom) view?.setZoomFactor(level)
  if (view && delta === 0) void resetPinch(view)?.catch(notifyError)
  showToast({ message: zoomLabel(level), click: 'dismiss' })
}

export function closePanel() {
  const { panel, little, options } = get()
  if (panel?.kind === 'bar' && options.mode === 'little' && !little) {
    void request('window', 'close')
    return
  }
  dismiss()
  focusContent()
}
export function escape(exit = true) {
  const s = get()
  if (s.permissions.length && !s.panel && !s.library) {
    const { page, status } = current(s)
    const question = s.permissions.find(
      (p) => p.guestId === status?.guestId && p.origin === webURL(page?.url ?? '')?.origin,
    )
    if (question?.application || question?.protocol) {
      void request('permission', { id: question.id, allow: false, save: false })
      return
    }
    if (question?.device) {
      void request('deviceChoice', { id: question.id, action: 'cancel' })
      return
    }
  }
  if (s.sidebarRing) {
    update((d) => {
      d.sidebarRing = undefined
    })
    focusContent()
    return
  }
  if (s.editingZap) {
    update((s) => {
      s.editingZap = false
      s.picker = false
    })
    return
  }
  if (s.panel) {
    if (s.panel.kind === 'bar' && s.panel.placement === 'developer')
      update((state) => {
        state.developerDraft = undefined
      })
    closePanel()
    return
  }
  if (s.library) {
    if (exit && s.fullscreen && !current(s).page) {
      void request('window', 'exitFullscreen')
      return
    }
    showLibrary()
    focusContent()
    return
  }
  if (s.find) {
    stopFind()
    return
  }
  if (s.mediaFullscreen && !s.edge) {
    leavePlayer(s.mediaFullscreen)
    return
  }
  if (s.peek && !s.mediaFullscreen) {
    if (exit) closePeek()
    return
  }
  if (s.instant?.active && s.instant.spaceId === s.spaceId && !s.drag && !s.editing) {
    cancelInstant()
    return
  }
  if (s.multi.length || s.drag || s.editing || s.edge || s.downloadPopup) {
    update((d) => {
      d.drag = undefined
      d.editing = undefined
      d.edge = false
      d.downloadPopup = undefined
    })
    return
  }
  if (s.fullscreen) {
    const stroke = exit && exitShortcut(s.data.settings.shortcuts, isMac())
    if (!stroke) return
    const { page } = current(s)
    const retry = s.toast?.retry
    if (
      !page ||
      (retry?.exitFullscreen && retry.stroke === stroke && retry.pageId === page.id && !s.toast?.leaving)
    ) {
      // A repeated key during the outgoing native transition must never
      // toggle the browser back into another full-screen Space.
      void request('window', 'exitFullscreen')
    } else {
      showToast({
        message: 'again to exit fullscreen',
        label: 'Edit the shortcut',
        action: 'settings:Shortcuts/escape',
        retry: { pageId: page.id, stroke, exitFullscreen: true },
      })
    }
    return
  }
  if (s.options.mode === 'little') {
    if (exit) closeCurrent()
    return
  }
  if (s.options.mode === 'settings') {
    void request('window', 'close')
    return
  }
  if (current().status?.loading) void guestAction('stop')
}

export function switcher(direction: number) {
  const state = get()
  const { panel, data, options } = state
  if (options.mode === 'little' || options.mode === 'settings') return
  const { tab } = current()
  const previous = panel?.kind === 'switcher' ? panel : undefined
  const ids = previous?.ids ?? recentTabs(data, tab?.id, state)
  if (!ids.length || (!previous && ids.length === 1 && tab)) return
  const index = switcherIndex(ids.length, direction, previous?.keyIndex ?? (tab ? 0 : undefined))
  const key = keyFor(direction > 0 ? 'switcher' : 'reverseSwitcher', data.settings.shortcuts, isMac())
  const modifier = previous?.modifier ?? switcherModifier(key, isMac())
  if (!modifier) {
    focusTab(ids[index])
    return
  }
  present({
    kind: 'switcher',
    ids,
    index,
    keyIndex: index,
    started: previous?.started ?? performance.now(),
    modifier,
  })
}

export function finishSwitcher(key?: string) {
  if (!key || key === 'Control' || key === 'Meta') releaseControl()
  const p = get().panel
  if (p?.kind === 'switcher' && (!key || key === p.modifier)) focusTab(p.ids[p.index])
}
export async function closeSwitcherCard() {
  const p = get().panel
  if (p?.kind !== 'switcher') return
  // Reconciliation removes the card in place. If Control was released
  // during a page's unload question, never reopen the old switcher.
  await closeTabs([p.ids[p.index]])
}
export function confirm(
  title: string,
  description: string,
  label: string,
  action: string,
  target?: string,
) {
  present({ kind: 'confirm', title, description, label, action, target })
}

function runForTab(id: string, tab: Tab) {
  const s = get()
  const spaceId = s.spaceId
  const page = activePage(tab)
  switch (id) {
    case 'pin':
      pin(tab, spaceId, true)
      break
    case 'favorite': {
      if (s.options.mode !== 'browser') return
      const saved = current(s).profile.favorites.includes(tab.id)
      void moveTo([tab.id], { spaceId, zone: saved ? 'pinned' : 'favorites' })
      break
    }
    case 'replacePin':
      replacePin(tab.id)
      break
    case 'reset':
      resetTab(tab.id)
      break
    case 'duplicate':
      duplicateTab(tab.id)
      break
    case 'rename':
      editItem(tab.id)
      break
    case 'mute':
      update((d) => {
        const p = pageById(d, page.id)
        if (p) p.muted = !p.muted
      })
      break
    case 'removePane':
      if (tab.pages.length > 1) separate(tab.id, page.id, true)
      break
    case 'separate':
      separate(tab.id, page.id)
      break
    case 'unsplit':
      separate(tab.id)
      break
    case 'shareSplit':
      if (tab.pages.length > 1) present({ kind: 'shareGroup', ids: [tab.id] })
      break
    case 'priorPane':
    case 'nextPane':
      organize('Move Split Pane', (d) => {
        const selected = tabById(d.data, tab.id)
        if (!selected) return
        const from = selected.pages.findIndex((p) => p.id === page.id)
        movePane(selected, page.id, from + (id === 'priorPane' ? -1 : 1))
      })
      focusContent()
      break
    case 'flip':
      organize('Convert Split View', (d) => {
        tabById(d.data, tab.id)!.axis = tab.axis === 'horizontal' ? 'vertical' : 'horizontal'
      })
      break
    case 'expandPane':
      if (tab.pages.length > 1)
        organize('Expand Split Pane', (d) => {
          const current = tabById(d.data, tab.id)!
          const selected = current.pages.findIndex((p) => p.id === page.id)
          if (selected !== -1) current.weights = expandedWeights(current.pages.length, selected)
        })
      break
  }
}

// The button *inside* the revealed sidebar explicitly docks it. The
// window shortcut over a player only toggles the temporary overlay.
export function dockSidebar() {
  const id = get().mediaFullscreen
  if (!id) return execute('sidebar')
  leavePlayer(id)
  update((s) => {
    s.layout.sidebarHidden = false
    s.edge = false
  })
}

export function execute(binding: string) {
  const id = commandForBinding(binding)
  const state = get()
  const { tab, space, page, profile } = current(state)
  const settingsData = state.data.settings
  const panel = state.panel
  if (panel?.kind === 'switchArc' && isSwitchFind(id)) {
    switchFind(id)
    return
  }
  if (id === 'about') {
    if (panel) dismiss()
    void request('window', 'about').catch(notifyError)
    return
  }
  if (id === 'pasteMatch' || id === 'hideArc' || id === 'hideOthers' || id === 'minimize') {
    void request('window', id)
    return
  }
  if (id === 'edit:spellcheck') {
    patchWorkspace((data) => {
      const profile = data.profiles.find((p) => p.id === current(state).profile.id)
      if (profile) profile.spellcheck = !(profile.spellcheck ?? data.settings.spellcheck)
    })
    return
  }
  if (id === 'findReplace') return
  if (state.options.mode === 'blank') {
    if (
      [
        'pin',
        'favorite',
        'move',
        'newFolder',
        'expandFolders',
        'collapseFolders',
        'expandPins',
        'collapsePins',
      ].includes(id)
    ) {
      dismiss()
      toast('Use Move to… to put tabs in a Space.')
      return
    }
    if (['newSpace', 'manageSpaces', 'import', 'archive', 'boosts'].includes(id)) {
      dismiss()
      void request('command', { id })
      return
    }
  }
  if (id === 'openExtensions' || id === 'siteControls') {
    openControl(id === 'openExtensions')
    return
  }
  if (id === 'devMode' && page) {
    toggleDeveloper(page)
    return
  }
  if (id === 'escape' || id === 'cancelPageUI') {
    if (!state.library) escape(id === 'escape')
    return
  }
  if (state.options.mode === 'settings' && !id.startsWith('settings:') && id !== 'settings') {
    if (id === 'close' || id === 'closeWindow') void request('window', 'close')
    else void request('command', { id })
    return
  }
  if (id === 'taskManager') {
    if (panel) dismiss()
    void request('showTasks', undefined).catch(notifyError)
    return
  }
  if (id === 'close') {
    if (state.options.mode === 'little' && (panel?.kind === 'openIn' || panel?.kind === 'bar')) {
      closePanel()
      return
    }
    if (panel?.kind === 'switcher') {
      closeSwitcherCard()
      return
    }
    closeCurrent()
    return
  }
  if (id === 'switcher' || id === 'reverseSwitcher') {
    switcher(id === 'switcher' ? 1 : -1)
    return
  }
  if (id === 'newTab' || id === 'location' || id === 'gptMessage') {
    openBar(id === 'gptMessage' ? 'chat' : id === 'newTab' && !state.little ? 'new' : 'location')
    return
  }
  if (
    id === 'library' ||
    id === 'manageSpaces' ||
    ['history', 'archive', 'downloads', 'media', 'documents', 'boosts', 'extensions'].includes(id)
  ) {
    library(
      (id === 'library'
        ? libraryDestination(state)
        : id === 'manageSpaces'
          ? 'spaces'
          : id) as LibrarySection,
    )
    return
  }
  const switching = id.startsWith('space:') || id === 'nextSpace' || id === 'previousSpace'
  if (id === 'copy' && panel?.kind === 'bar' && panel.copyURL) {
    const url = cleanURL(panel.copyURL)
    void copyText(url, 'Copied Current URL', url)
    return
  }
  // A shortcut that only copies the current address leaves the field,
  // selection and undo stack intact. Enter on a Command Bar result
  // already dismissed the panel before dispatching its action.
  const copying = panel?.kind === 'bar' && (id === 'copy' || id === 'markdown' || id === 'quote')
  if (panel && !copying && !(switching && followsSpace(state))) dismiss()
  if (id === 'pin' && state.multi.length) return pinSelection()
  if (id === 'duplicate' && state.multi.length && !state.peek) return duplicateItems(state.multi)
  if (
    page?.url.startsWith('arc://easel/') &&
    ['undo', 'redo', 'zoomIn', 'zoomOut', 'resetZoom', 'save', 'reload', 'share'].includes(id)
  ) {
    const canvas = document.querySelector(
      '.page-frame.active .easel-editor, .page-frame.peek .easel-editor',
    )
    if (canvas) {
      canvas.dispatchEvent(new CustomEvent('arc:easel', { detail: id }))
      return
    }
  }
  if (id === 'extensionShortcuts') {
    openURL(extensionsURL('shortcuts'))
    return
  }
  if (id.startsWith('focus:')) {
    focusTab(id.slice(6))
    return
  }
  const newDocument = creationURL(id)
  if (newDocument) {
    openURL(newDocument)
    return
  }
  if (
    state.options.mode === 'browser' &&
    (id === 'manageSearch' || id === 'managePasswords' || id === 'settings:Profiles')
  ) {
    if (id === 'settings:Profiles') settings('Profiles/Profile/' + current(state).profile.id)
    else openURL(settingsURL(id === 'manageSearch' ? 'searchEngines' : 'passwords'))
    return
  }
  if (id.startsWith('settings:')) {
    settings(id.slice(9))
    return
  }
  if (
    state.options.mode === 'little' &&
    (id.startsWith('space:') || id.startsWith('index:') || id === 'nextSpace' || id === 'previousSpace')
  )
    return
  if (id.startsWith('space:')) {
    const target = id.startsWith('space:id:')
      ? state.data.spaces.find((space) => space.id === id.slice(9))
      : state.data.spaces[Number(id.slice(6)) - 1]
    if (target) focusSpace(target.id, 'switch')
    return
  }
  if (id.startsWith('pane:') || id === 'focusNextPane' || id === 'focusPreviousPane') {
    const count = tab?.pages.length ?? 0
    const index = tab?.pages.findIndex((p) => p.id === tab.activePage) ?? -1
    const next = id.startsWith('pane:')
      ? Number(id.slice(5)) - 1
      : (index + count + (id === 'focusNextPane' ? 1 : -1)) % count
    const target = tab?.pages[next]
    if (tab && tab.pages.length > 1 && target && !state.peek) {
      update((s) => changeActivePage(s, tabById(s.data, tab.id)!, target.id))
      focusContent()
    }
    return
  }
  if (id.startsWith('index:')) {
    const ids = tabsIn(state.data, space, true, settingsData.includeFavorites, state.layout)
    const index = Number(id.slice(6)) - 1
    const target = index === 8 && !settingsData.ninthItem ? ids.at(-1) : ids[index]
    if (target) focusTab(target)
    return
  }
  switch (id) {
    case 'undo':
      undo()
      break
    case 'redo':
      undo(true)
      break
    case 'newWindow':
      void request('openWindow', { mode: 'browser', command: 'newTab' })
      break
    case 'blank':
      // Capture this window’s Profile before a pending Space change or another
      // window taking focus can change the main process’s last active Space.
      void request('openWindow', { mode: 'blank', command: 'newTab', profileId: profile.id })
      break
    case 'incognito':
      void request('openWindow', { mode: 'incognito', profileId: profile.id })
      break
    case 'little':
      void request('openWindow', { mode: 'little', spaceId: space.id })
      break
    case 'closeWindow':
      void request('window', 'close')
      break
    case 'fullscreen':
      if (state.mediaFullscreen) leavePlayer(state.mediaFullscreen)
      else void request('window', 'fullscreen')
      break
    case 'stayOnTop':
    case 'copyInfo':
    case 'revealData':
    case 'checkUpdates':
    case 'defaultBrowser':
      void request('window', id)
      break
    case 'restoreData':
      if (state.options.mode === 'browser') present({ kind: 'restoreData' })
      else void request('command', { id })
      break
    case 'moveHere':
      if (state.peek || state.little) promote()
      else openBar('move')
      break
    case 'moveTo':
      if (state.little) {
        if (state.data.spaces.length > 1 && panel?.kind !== 'openIn') present({ kind: 'openIn' })
      } else openBar('move')
      break
    case 'clearToday':
      void clearToday(space.id)
      break
    case 'reopen':
      restoreEntry()
      break
    case 'clearArchive':
      if (!hasArchive(state.data, current(state).profile.id)) break
      confirm(
        "Are you sure you'd like to Clear Archive?",
        'This action is permanent.',
        'Clear Archive',
        'archive',
        current(state).profile.id,
      )
      break
    case 'newFolder':
      present({ kind: 'newFolder', spaceId: space.id, profileId: space.profileId, ids: state.multi })
      break
    case 'collapseFolders':
    case 'expandFolders':
      organize(id === 'expandFolders' ? 'Expand All Folders' : 'Collapse All Folders', (s) => {
        for (const item of Object.values(s.data.items))
          if (item.kind === 'folder' && locate(s.data, item.id)?.spaceId === s.spaceId)
            setFolderOpen(s.data, item, s.layout, id === 'expandFolders', tab?.id)
      })
      break
    case 'expandPins':
    case 'collapsePins':
      if (hiddenSpaceHeader(state.data, space)) break
      update((s) => {
        s.layout.collapsed[space.id] = id === 'collapsePins'
      })
      break
    case 'previousSpace':
      moveSpace(-1)
      break
    case 'nextSpace':
      moveSpace(1)
      break
    case 'cycleBackward':
    case 'cycleForward':
      visitTab(id === 'cycleForward' ? 1 : -1)
      break
    case 'nextTab':
      cycleTab(1)
      break
    case 'previousTab':
      cycleTab(-1)
      break
    case 'sidebar':
      if (state.mediaFullscreen) {
        update((s) => {
          s.edge = !s.edge
          s.edgeFromKey = s.edge || undefined
        })
        break
      }
      update((s) => {
        s.edge = false
        s.layout.sidebarHidden = !s.layout.sidebarHidden
        s.library = undefined
      })
      if (state.library) focusContent()
      break
    case 'toolbar':
      if ((tab && tab.pages.length > 1) || (state.fullscreen && state.layout.sidebarHidden)) return
      update((s) => {
        s.layout.toolbar = !s.layout.toolbar
      })
      break
    case 'reveal':
      update((s) => {
        if (!tab) return
        if (s.layout.sidebarHidden || s.mediaFullscreen) {
          s.edge = !s.edge
          if (!s.edge) return
          s.edgeFromKey = true
        }
        revealItem(s, tab.id)
        s.sidebarReveal = { spaceId: space.id, id: tab.id }
        if (!s.layout.sidebarHidden && !s.mediaFullscreen && !usesToolbar(s)) {
          hidePanel(s)
          s.find = undefined
          s.library = undefined
          s.editing = undefined
          s.sidebarRing = { spaceId: space.id, id: tab.id }
        }
      })
      break
    case 'split':
    case 'vertical':
    case 'splitTop':
    case 'splitBottom':
    case 'splitLeft':
    case 'splitRight': {
      const horizontal = ['split', 'splitLeft', 'splitRight'].includes(id)
      const before = id === 'splitTop' || id === 'splitLeft'
      if (state.peek) promote(space.id, horizontal ? 'horizontal' : 'vertical')
      else if (tab && tab.pages.length < MAX_PANES)
        openBar(horizontal ? 'split' : 'vertical', undefined, { before })
      else toast(tab ? 'Cannot Add New Pane' : 'Open a tab to start a Split View.')
      break
    }
    case 'copy':
    case 'markdown':
    case 'quote':
      if (state.multi.length) void copyPages(selectedPages(state.data, state.multi), id)
      else if (page) void copyPages([page], id)
      break
    case 'paste':
      void request('clipboard', {}).then((v) => {
        const url = asAddress(v)
        if (url) openURL(url)
        else openBar('new', v)
      })
      break
    case 'browserSettings':
      if (state.options.mode === 'browser') openURL('arc://settings')
      else void request('command', { id: 'browserSettings' })
      break
    case 'settings':
      settings()
      break
    case 'routes':
      settings('Links/Routes')
      break
    case 'newProfile':
    case 'profile':
      present({ kind: 'profile', spaceId: space.id, create: id === 'newProfile' })
      break
    case 'theme':
      present({ kind: 'theme', spaceId: space.id })
      break
    case 'newSpace':
      present({ kind: 'newSpace' })
      break
    case 'editSpace':
      present({ kind: 'spaceDialog', action: 'rename', id: space.id })
      break
    case 'muteAll':
    case 'unmuteAll':
      void request('muteTabs', { profileId: current(state).profile.id, mute: id === 'muteAll' }).catch(
        notifyError,
      )
      break
    case 'resetSpace':
      void request('resetPins', { spaceId: space.id }).catch(notifyError)
      break
    case 'find':
      if (page && webUIEntry(page.url) && !noticeFrame(page.id))
        document
          .querySelector<HTMLElement>('[data-page="' + CSS.escape(page.id) + '"] .web-settings')
          ?.dispatchEvent(new Event('webui-find'))
      else openFind()
      break
    case 'findSelection':
      void findSelection()
      break
    case 'jumpSelection':
      void guestAction('jumpSelection')
      break
    case 'findNext':
      findInPage(true)
      break
    case 'findPrev':
      findInPage(false)
      break
    case 'clearSiteCookies':
    case 'clearSiteCache': {
      const origin = page && webURL(page.url)?.origin
      if (!page || !origin) break
      const kind = id === 'clearSiteCache' ? 'cache' : 'cookiesOnly'
      void request('clear', { profileId: current().profile.id, origin, kinds: [kind] })
        .then(() => {
          if (pageById(get(), page.id)?.url === page.url)
            void guestAction(kind === 'cache' ? 'hardReload' : 'reload', page)
        })
        .catch(notifyError)
      break
    }
    case 'openFile':
      void openDocument()
      break
    case 'forceReload':
      void guestAction('hardReload')
      break
    case 'reload':
    case 'back':
    case 'forward':
    case 'stop':
    case 'source':
    case 'inspect':
    case 'devtools':
    case 'network':
    case 'console':
    case 'print':
    case 'save':
      void guestAction(id)
      break
    case 'zoomIn':
    case 'zoomOut':
    case 'resetZoom':
      zoom(id === 'zoomIn' ? 1 : id === 'zoomOut' ? -1 : 0)
      break
    case 'light':
    case 'dark':
    case 'auto':
      patchWorkspace((d) => {
        d.settings.appearance = id
      })
      break
    case 'joinMeeting':
      void joinMeeting()
      break
    case 'newNote':
    case 'newEasel':
    case 'noteSplit':
      makeDocument(id === 'newEasel' ? 'easel' : 'note', id === 'noteSplit')
      break
    case 'shareBoost':
      shareBoost()
      break
    case 'boost':
      editBoost()
      break
    case 'capture':
    case 'captureFull':
    case 'captureVisible':
    case 'portrait':
      if (page && liveViews.has(page.id))
        present({
          kind: 'capture',
          mode:
            id === 'captureFull'
              ? 'full'
              : id === 'captureVisible'
                ? 'visible'
                : id === 'portrait'
                  ? 'portrait'
                  : 'area',
        })
      else toast('Open a web page to take a Capture.')
      break
    case 'pictureInPicture':
      if (page && documentURL(page.url)) void guestAction('pictureInPicture', page)
      else toast('Play a video to open Picture in Picture.')
      break
    case 'cast': {
      const guestId = current().status?.guestId
      if (page && guestId && webURL(page.url))
        present({ kind: 'cast', guestId, pageId: page.id, id: uid() })
      else toast('Open a web page to cast.')
      break
    }
    case 'shortcuts':
      dismiss()
      void request('essentialShortcuts', undefined)
      break
    case 'share':
      if (page) void shareLink(page.url)
      break
    case 'shareArc':
      present({ kind: 'gift' })
      break
    case 'privacy':
      openURL(projectURL + '/blob/main/docs/privacy.md')
      break
    case 'releaseNotes':
      openURL(projectURL + '/commits/main/')
      break
    case 'contact':
      openURL(projectURL + '/issues')
      break
    case 'helpCenter':
      openURL('https://resources.arc.net/hc/en-us')
      break
    case 'help':
      openURL('arc://welcome', { title: 'Getting Started' })
      break
    case 'clearData':
      present({ kind: 'clearData' })
      break
    case 'addExtension':
      openURL('https://chromewebstore.google.com/')
      break
    case 'readingList':
      showArticles()
      break
    case 'saveReading':
      void saveArticle()
      break
    case 'switchArc':
      if (state.options.mode === 'browser') present({ kind: 'switchArc' })
      else toast('Use a regular window to switch from Arc.')
      break
    case 'import':
      present({ kind: 'import' })
      break
    case 'importEasels':
      void importEasels()
      return
    case 'exportNotes':
      void exportNotes()
      break
    case 'export':
      if (state.options.mode === 'browser') void exportFile('markdown')
      else void request('command', { id })
      break
    default:
      if (tab) runForTab(id, tab)
  }
}

export function handleKey(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || get().shortcutRecording) return
  const { panel, intro, editing } = get()
  // Escape cancels while the switcher's modifier is still down, even
  // when that key is Control on a Mac or the shortcut was reassigned.
  if (panel?.kind === 'switcher' && event.key === 'Escape') {
    event.preventDefault()
    closePanel()
    return
  }
  const editor =
    event.target instanceof HTMLElement &&
    (event.target.matches('input,textarea,select') || event.target.isContentEditable)
  if (event.key === 'Escape' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    if (editing) return
    event.preventDefault()
    if (get().fullscreen && (event.repeat || (editor && !panel && !get().library && !get().find))) return
    if (intro && !panel)
      update((s) => {
        s.data.onboarded = true
        s.intro = false
      })
    else escape(exitShortcut(get().data.settings.shortcuts, isMac()) === 'Escape')
    return
  }
  if (intro && panel?.kind !== 'switchArc') return
  const stroke = keyStroke(
    {
      key: event.key,
      code: event.code,
      meta: event.metaKey,
      control: event.ctrlKey,
      shift: event.shiftKey,
      alt: event.altKey,
    },
    isMac(),
    get().data.settings.shortcuts,
  )
  const cmd = actionFor(stroke, get().data.settings.shortcuts, isMac())
  if (intro && !isSwitchFind(cmd)) return
  if (editor && (/^(Mod\+(?:Shift\+)?(Z|Left|Right|Up|Down|Backspace))$/.test(stroke) || !cmd)) return
  if (!editor && ['Mod+Z', 'Mod+Shift+Z'].includes(stroke)) {
    if (!panel && current().page?.url.startsWith('arc://easel/')) {
      event.preventDefault()
      execute(event.shiftKey ? 'redo' : 'undo')
      return
    }
    if (undo(event.shiftKey)) event.preventDefault()
    return
  }
  if (panel?.kind === 'switcher' && ['Enter', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(event.key)) {
    event.preventDefault()
    if (event.key !== 'Enter')
      switcher(event.key === 'ArrowRight' || (event.key === 'Tab' && !event.shiftKey) ? 1 : -1)
    return
  }
  // Inside the switcher the W key follows its held modifier (⌃W by
  // default), independently of the shortcut bound to Archive Tab.
  if (
    panel?.kind === 'switcher' &&
    shortcutCode(event) === 'KeyW' &&
    event.getModifierState(panel.modifier)
  ) {
    event.preventDefault()
    if (!event.repeat) void closeSwitcherCard()
    return
  }
  if (!cmd || cmd === 'findReplace') return
  event.preventDefault()
  if (
    !event.repeat ||
    [
      'switcher',
      'reverseSwitcher',
      'nextTab',
      'previousTab',
      'cycleBackward',
      'cycleForward',
      'focusNextPane',
      'focusPreviousPane',
      'zoomIn',
      'zoomOut',
    ].includes(cmd)
  )
    execute(cmd)
}
