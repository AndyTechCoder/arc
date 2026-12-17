import { chooseCalendar, liveMenu } from './liveCalendar'
import { refreshPulls } from '../spaces/GitHubFolder'
import { archiveRange, sidebarMenu } from '../../shared/sidebarMenu'
import {
  activePage,
  bookmark,
  changeFavoriteProfile,
  combine,
  descendants,
  locate,
  tabById,
  tabsIn,
} from '../../shared/workspace'
import type { ID, Page } from '../../shared/types'
import { current, get, organize, present, request, selectInWindow, update } from '../store'
import {
  canCloseTabs,
  closeTabs,
  editItem,
  focusContent,
  focusTab,
  joinTabs,
  moveTo,
  openBar,
  separate,
} from '../browser/navigation'
import { confirm, copyPages, createFolder, duplicateItems, editBoost, execute } from '../browser/actions'

function toggleMute(pages: Page[]) {
  const mute = !pages.some((p) => p.muted)
  const ids = new Set(pages.map((p) => p.id))
  update((s) => {
    for (const item of Object.values(s.data.items)) {
      if (item.kind === 'tab') for (const p of item.pages) if (ids.has(p.id)) p.muted = mute
    }
  })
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
    loaded,
  })
  if (!entries.length) return
  if (ids.length === 1) entries.unshift(...liveMenu(id))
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
  const targets = descendants(state.data, ids).flatMap((key) => tabById(state.data, key)?.pages ?? [])
  const folder = selected.kind === 'folder'
  if (result.startsWith('calendar:')) return chooseCalendar(id, result)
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
    if (!(await canCloseTabs([id]))) return
    organize((d) => {
      changeFavoriteProfile(d.data, id, result.slice(8))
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
      organize((d) => {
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
      organize((d) => {
        const t = tabById(d.data, id)
        if (!t || t.pages.length !== 1) return
        const p = activePage(t)
        if (p.home) p.home = bookmark(p)
      })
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
    case 'copy':
    case 'markdown':
      void copyPages(targets, result)
      break
    case 'split': {
      if (ids.length > 1) {
        const order = tabsIn(state.data, current().space).filter((i) => ids.includes(i))
        if (order.length !== ids.length) break
        organize((d) => {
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
      organize((d) => {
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
      if (folder && ids.length === 1)
        confirm(
          selected.github ? 'Delete your GitHub Live Folder?' : 'Delete “' + selected.name + '”?',
          selected.github
            ? 'You can restore this folder at any time by right-clicking the sidebar.'
            : 'Tabs inside this folder will be moved to the Archive.',
          'Delete Folder',
          'folder',
          id,
        )
      else closeTabs(ids, true)
      break
  }
}
