import type { NativeMenuItem as Entry } from '../../shared/bridge'
import { activePage, descendants, locate, tabById } from '../../shared/workspace'
import type { ID } from '../../shared/types'
import { current, get, organize, present, request, update } from '../store'
import {
  closeTabs,
  editItem,
  focusTab,
  moveTo,
  openBar,
  resetTab,
  separate,
} from '../browser/navigation'
import { confirm, copyPages, createFolder, duplicateTab, execute } from '../browser/actions'

const item = (id: string, label: string, key?: string, disabled = false): Entry => ({
  id,
  label,
  key,
  disabled,
})
const divider: Entry = {}
export async function itemMenu(id: ID) {
  const s = get()
  const data = s.data
  const spaceId = s.spaceId
  const selected = data.items[id]
  const pos = locate(data, id, spaceId)
  if (!pos || !selected) return
  const ids = s.multi.includes(id) ? s.multi : [id]
  const many = ids.length > 1
  const folder = selected.kind === 'folder'
  const today = pos.zone === 'today'
  const favorite = pos.zone === 'favorites'
  const page = !folder ? activePage(selected) : undefined
  const nested = descendants(data, ids)
  const move: Entry[] = [
    ...(!folder
      ? [
          item('pin', today ? 'Pin to Sidebar' : 'Move to Today'),
          item('favorite', favorite ? 'Remove from Favorites' : 'Add to Favorites'),
        ]
      : []),
    divider,
    ...data.spaces
      .filter((space) => space.id !== spaceId)
      .map((space) => item('space:' + space.id, (space.icon ? space.icon + '  ' : '') + space.name)),
    ...descendants(data, current(s).space.pinned)
      .filter((key) => data.items[key].kind === 'folder' && !nested.includes(key))
      .map((id) => item('folder:' + id, data.items[id].name ?? 'Folder')),
  ]
  const entries: Entry[] = [
    ...(folder && !many
      ? [
          item('new', 'New Tab in Folder'),
          item('newFolder', 'New Folder'),
          item('preview', 'Preview Folder'),
          divider,
        ]
      : []),
    ...(!folder && !many
      ? [
          item('pin', today ? 'Pin Tab' : 'Unpin Tab', 'Mod+D'),
          item('favorite', favorite ? 'Remove from Favorites' : 'Add to Favorites'),
          ...(!today
            ? [
                item('reset', 'Reset to Pinned URL', undefined, page?.home?.url === page?.url),
                item('replace', 'Replace Pin with Current URL'),
              ]
            : []),
          divider,
        ]
      : []),
    ...(!many
      ? [item('rename', 'Rename…'), item('icon', 'Change Icon…'), item('duplicate', 'Duplicate')]
      : []),
    { label: 'Move to', submenu: move },
    ...(many ? [item('group', 'New Folder with ' + ids.length + ' Items')] : []),
    ...(!folder && !many
      ? [
          item('mute', page?.muted ? 'Unmute Tab' : 'Mute Tab'),
          ...(selected.pages.length > 1
            ? [item('flip', 'Flip Split View'), item('apart', 'Separate All Tabs')]
            : [item('split', 'Open in Split View'), item('little', 'Open in Little Arc')]),
        ]
      : []),
    divider,
    item('copy', folder || many ? 'Copy All Links' : 'Copy URL', 'Mod+Shift+C'),
    item('markdown', 'Copy as Markdown'),
    divider,
    ...(today || many
      ? [item('close', many ? 'Archive ' + ids.length + ' Tabs' : 'Archive Tab', 'Mod+W')]
      : []),
    ...(today && !many
      ? [item('others', 'Archive Other Tabs'), item('below', 'Archive Tabs Below')]
      : []),
    ...(!today && !many
      ? [
          ...(!folder ? [item('close', 'Close Tab', 'Mod+W')] : []),
          item('remove', folder ? 'Delete Folder…' : 'Remove from Sidebar'),
        ]
      : []),
  ]
  const blank = s.options.mode === 'blank'
  if (blank) {
    const spaces = await request('mainSpaces', undefined)
    const at = entries.findIndex((v) => v.label === 'Move to')
    if (at >= 0)
      entries[at].submenu = spaces.map(({ id, name, icon }) => ({
        id: 'main:' + id,
        label: (icon + ' ' + name).trim(),
      }))
  }
  const result = await request('menu', {
    items: blank ? entries.filter((v) => !['pin', 'favorite', 'group'].includes(v.id ?? '')) : entries,
  })
  if (result?.startsWith('main:')) {
    await request('transferTabs', { ids, active: id, spaceId: result.slice(5) })
    return
  }
  if (!result || !get().data.items[id]) return
  if (result.startsWith('space:')) {
    moveTo(ids, { spaceId: result.slice(6), zone: today ? 'today' : 'pinned' })
    return
  }
  if (result.startsWith('folder:')) {
    moveTo(ids, { spaceId, zone: 'pinned', folderId: result.slice(7) })
    return
  }
  switch (result) {
    case 'group':
      createFolder({ spaceId, zone: 'pinned' }, ids)
      break
    case 'new':
      openBar('new', '', { spaceId, zone: 'pinned', folderId: id })
      break
    case 'newFolder':
      createFolder({ spaceId, zone: 'pinned', folderId: id }, [])
      break
    case 'preview':
      present({ kind: 'folder', id })
      break
    case 'pin':
      moveTo(ids, { spaceId, zone: today ? 'pinned' : 'today' })
      break
    case 'favorite':
      moveTo(ids, { spaceId, zone: favorite ? 'pinned' : 'favorites' })
      break
    case 'rename':
      editItem(id)
      break
    case 'icon':
      present({ kind: 'icon', id })
      break
    case 'reset':
      resetTab(id)
      break
    case 'replace':
      organize((state) => {
        for (const p of tabById(state.data, id)?.pages ?? [])
          p.home = { url: p.url, title: p.title, favicon: p.favicon }
      })
      break
    case 'mute':
      update((state) => {
        const t = tabById(state.data, id)!
        activePage(t).muted = !page?.muted
      })
      break
    case 'duplicate':
      duplicateTab(id)
      break
    case 'copy':
    case 'markdown':
      void copyPages(
        nested.flatMap((key) => tabById(data, key)?.pages ?? []),
        result,
      )
      break
    case 'little':
      if (page) void request('openWindow', { mode: 'little', spaceId, url: page.url })
      break
    case 'split':
      if (current().tab?.id === id) execute('split')
      else {
        const active = current().tab?.id
        if (!active) {
          focusTab(id)
          execute('split')
          break
        }
        const { joinTabs } = await import('../browser/navigation')
        joinTabs(active, id, 'horizontal')
      }
      break
    case 'apart':
      separate(id)
      break
    case 'flip':
      focusTab(id)
      execute('flip')
      break
    case 'close':
      closeTabs(ids)
      break
    case 'others':
      closeTabs(
        current().space.today.filter((i) => i !== id),
        false,
        true,
      )
      break
    case 'below':
      closeTabs(current().space.today.slice(pos.index! + 1), false, true)
      break
    case 'remove':
      if (folder)
        confirm(
          'Delete “' + selected.name + '”?',
          'Tabs inside this folder will be moved to the Archive.',
          'Delete Folder',
          'folder',
          id,
        )
      else closeTabs([id], true)
  }
}
