import { chooseCalendar, liveMenu } from './liveCalendar'
import { feedKey, filterRepository, toggleFeedFilter } from '../../shared/pulls'
import { badgeSite, setBadging } from '../../shared/favoriteBadge'
import { pullStatus, refreshPulls } from '../spaces/GitHubFolder'
import { insertDroppedTabs, pastedLinks } from '../../shared/droppedTabs'
import { archiveRange, menuPull, sidebarMenu } from '../../shared/sidebarMenu'
import {
  changeFavoriteProfile,
  combine,
  selectionContents,
  selectTab,
  locate,
  tabById,
  tabsIn,
} from '../../shared/workspace'
import type { ID, Page } from '../../shared/types'
import {
  current,
  get,
  organize,
  irreversible,
  present,
  request,
  selectInWindow,
  toast,
  notifyError,
  update,
} from '../store'
import {
  approveProfileMove,
  closeTabs,
  editItem,
  focusContent,
  focusTab,
  joinTabs,
  moveTo,
  openBar,
  replacePin,
  revealItem,
  separate,
} from '../browser/navigation'
import {
  confirm,
  copyPages,
  copyText,
  createFolder,
  duplicateItems,
  editBoost,
  execute,
} from '../browser/actions'

export function confirmDeleteFolder(id: ID) {
  const folder = get().data.items[id]
  if (folder?.kind !== 'folder') return
  confirm(
    folder.github ? 'Delete your GitHub Live Folder?' : 'Delete your “' + folder.name + '” folder?',
    folder.github
      ? 'You can restore this folder at any time by right-clicking the sidebar.'
      : 'Deleting this folder will archive the tabs inside it.',
    'Delete Folder',
    'folder',
    id,
  )
}

function toggleMute(pages: Page[]) {
  const mute = !pages.some((p) => p.muted)
  const ids = new Set(pages.map((p) => p.id))
  update((s) => {
    for (const item of Object.values(s.data.items)) {
      if (item.kind === 'tab') for (const p of item.pages) if (ids.has(p.id)) p.muted = mute
    }
  })
}

// A menu opening is never permission to read the pasteboard. Wait for
// the explicit Paste action and recheck the destination after the read.
async function pasteInFolder(id: ID, spaceId: ID, profileId: ID) {
  const links = pastedLinks(await request('clipboard', {}))
  if (!links.length) return toast('Copy a web address or a list of up to 32 links first.')
  let added = false
  organize(links.length === 1 ? 'New Tab' : 'New Tabs', (s) => {
    if (s.spaceId !== spaceId || s.data.items[id]?.kind !== 'folder') return
    const tabs = insertDroppedTabs(s.data, { spaceId, zone: 'pinned', folderId: id }, profileId, links)
    if (!tabs) return
    const first = tabs[0].id
    added = true
    selectTab(s.data, first, spaceId)
    selectInWindow(s, first)
    revealItem(s, first)
    s.sidebarReveal = { id: first, spaceId }
    s.editing = undefined
  })
  if (added) focusContent()
  else toast('The destination folder changed. Try pasting again.')
}

export async function itemMenu(id: ID, anchor: Element, option = false) {
  const s = get()
  const { data, spaceId } = s
  const { space, tab } = current(s)
  const selected = data.items[id]
  const pos = locate(data, id, spaceId)
  if (!pos || !selected) return
  const ids = s.multi.includes(id) ? s.multi : [id]
  const mainSpaces = s.options.mode === 'blank' ? await request('mainSpaces', undefined) : undefined
  const playing = new Set(
    Object.keys(s.awake).filter((k) => s.awake[k]?.audible || s.awake[k]?.media?.playing),
  )
  const loaded = selected.kind === 'tab' && selected.pages.some((p) => s.awake[p.id]?.guestId)
  const entries = sidebarMenu(data, {
    id,
    ids,
    spaceId,
    current: tab?.id,
    option,
    playing,
    mainSpaces,
    pullStatus:
      ids.length === 1 && selected.kind === 'folder' && selected.github ? pullStatus(id) : undefined,
    loaded,
  })
  if (!entries.length) return
  if (ids.length === 1 && !(selected.kind === 'folder' && selected.github))
    entries.unshift(...liveMenu(id))
  // Opening a native menu suspends focus. A different window can edit
  // this Space while it is open, so re-check the selection on return.
  const result = await request('menu', { items: entries })
  const state = get()
  if (
    !result ||
    state.spaceId !== spaceId ||
    ids.some((key) => !state.data.items[key] || locate(state.data, key, spaceId)?.spaceId !== spaceId)
  )
    return
  const targets = selectionContents(state.data, ids).flatMap(
    (key) => tabById(state.data, key)?.pages ?? [],
  )
  const folder = selected.kind === 'folder'
  if (result.startsWith('github-filter:') && selected.kind === 'folder' && selected.github) {
    const expected = feedKey(selected.github)
    const owner = state.data.items[id]
    if (
      owner?.kind !== 'folder' ||
      !owner.github ||
      feedKey(owner.github) !== expected ||
      current(state).space.profileId !== space.profileId
    )
      return
    const next = toggleFeedFilter(owner.github, result.slice('github-filter:'.length))
    if (!next) return
    if (next === 'team') {
      present({ kind: 'github', spaceId, id, setupTeam: true })
      return
    }
    organize('Filter Pull Requests', (d) => {
      const group = d.data.items[id]
      if (group?.kind !== 'folder' || !group.github || feedKey(group.github) !== expected) return
      group.github = next
      delete group.filteredPulls
    })
    await refreshPulls(id, true)
    return
  }
  if (result.startsWith('repo:') && selected.kind === 'folder' && selected.github) {
    const expected = feedKey(selected.github)
    organize(
      result === 'repo:restore-pulls' ? 'Show Hidden Pull Requests' : 'Filter Repositories',
      (d) => {
        const area = d.data.spaces.find((sp) => sp.id === spaceId)
        if (area?.profileId !== space.profileId || locate(d.data, id, spaceId)?.spaceId !== spaceId)
          return
        filterRepository(d.data, id, expected, result)
      },
    )
    return
  }
  if (result.startsWith('calendar:')) return chooseCalendar(id, result)
  if (result.startsWith('badge:')) {
    const pageId = result.slice(6)
    const original = tabById(data, id)?.pages.find((p) => p.id === pageId)
    const site = original && badgeSite(original)
    if (!site || pos.zone !== 'favorites') return
    const enabled = !!current(s).profile.badgingDisabledHosts?.includes(site.host)
    organize('Change Favorite Badge', (draft) => {
      const { profile } = current(draft)
      if (profile.id !== space.profileId || !profile.favorites.includes(id)) return
      const page = tabById(draft.data, id)?.pages.find((p) => p.id === pageId)
      if (page && badgeSite(page)?.host === site.host) setBadging(profile, site.host, enabled)
    })
    return
  }
  if (result.startsWith('main:')) {
    await request('transferTabs', { ids, active: id, spaceId: result.slice(5) })
    return
  }
  if (result.startsWith('space:')) {
    const destination = result.slice(6)
    if (destination !== spaceId)
      moveTo(ids, {
        spaceId: destination,
        zone: ids.every((key) => space.today.includes(key)) ? 'today' : 'pinned',
      })
    return
  }
  if (result.startsWith('profile:')) {
    const target = state.data.profiles.find((p) => p.id === result.slice(8))
    if (!target || target.id === space.profileId) return
    const approval = await approveProfileMove([id], target.name, 'profile')
    if (!approval) return
    organize(irreversible, (d) => {
      if (!approval.valid() || d.data.profiles.find((p) => p.id === target.id)?.name !== target.name)
        return
      if (changeFavoriteProfile(d.data, id, target.id) && approval.skip)
        d.data.settings.warnBeforeProfileMove = false
    })
    return
  }
  if (result.startsWith('part:')) {
    const [, pageId, action] = result.split(':')
    const page = tabById(state.data, id)?.pages.find((p) => p.id === pageId)
    if (!page) return
    if (action === 'separate' || action === 'archive') separate(id, page.id, action === 'archive')
    if (action === 'mute') toggleMute([page])
    if (action === 'copy' || action === 'markdown') void copyPages([page], action)
    return
  }
  switch (result) {
    case 'refreshPulls':
      await refreshPulls(id, true)
      break
    case 'liveSettings':
      present({ kind: 'github', spaceId, id })
      break
    case 'moveNew':
      present({ kind: 'newSpace', move: ids })
      break
    case 'convert':
      if (folder) present({ kind: 'newSpace', convert: id })
      break
    case 'group':
      createFolder({ spaceId, zone: 'pinned' }, ids)
      break
    case 'paste':
      if (folder && ids.length === 1)
        await pasteInFolder(id, spaceId, space.profileId).catch(notifyError)
      break
    case 'newFolder':
      createFolder({ spaceId, zone: 'pinned', folderId: id }, [])
      break
    case 'rename':
      editItem(id)
      break
    case 'icon':
      present({ kind: 'icon', id }, anchor.querySelector('.row-icon,.pane-chip') ?? anchor)
      break
    case 'resetInfo':
      organize('Reset Tab Info', (d) => {
        const t = tabById(d.data, id)
        if (!t) return
        delete t.icon
        delete t.name
      })
      break
    case 'edit':
      present({ kind: 'editPin', id }, anchor)
      break
    case 'replace':
      replacePin(id)
      break
    case 'mute':
      toggleMute(targets)
      break
    case 'boost':
      if (current().tab?.id === id) editBoost()
      break
    case 'duplicate':
      duplicateItems(ids)
      break
    case 'share':
      present({ kind: 'shareGroup', ids })
      break
    case 'copyPullNumber': {
      const expected = menuPull(data, id, space.profileId)
      const now = current(state).space
      if (
        expected &&
        ids.length === 1 &&
        now.profileId === space.profileId &&
        menuPull(state.data, id, now.profileId)?.url === expected.url
      )
        void copyText(String(expected.number), 'Copied PR #' + expected.number)
      break
    }
    case 'copy':
    case 'markdown':
      void copyPages(targets, result)
      break
    case 'split': {
      if (ids.length > 1) {
        const order = tabsIn(state.data, current().space).filter((i) => ids.includes(i))
        if (order.length !== ids.length) break
        organize('Add Split View', (d) => {
          let target = order[0]
          for (const key of order.slice(1)) {
            if (!combine(d.data, target, key, 'horizontal', false, spaceId)) break
            target = current(d).space.activeId!
          }
          selectInWindow(d, target)
        })
        focusContent()
        break
      }
      const active = current().tab?.id
      if (active && active !== id) joinTabs(active, id, 'horizontal')
      else {
        if (!active) focusTab(id)
        execute('split')
      }
      break
    }
    case 'add':
      focusTab(id)
      openBar(!folder && selected.axis === 'vertical' ? 'vertical' : 'split')
      break
    case 'apart':
      separate(id)
      break
    case 'flip':
      organize('Flip Split View', (d) => {
        const t = tabById(d.data, id)
        if (t && t.pages.length > 1) t.axis = t.axis === 'vertical' ? 'horizontal' : 'vertical'
      })
      break
    case 'close':
      closeTabs(ids)
      break
    case 'others':
    case 'above':
    case 'below':
      closeTabs(archiveRange(current().space.today, ids, result), false, true)
      break
    case 'remove':
      if (folder && ids.length === 1) confirmDeleteFolder(id)
      else closeTabs(ids, true)
      break
  }
}
