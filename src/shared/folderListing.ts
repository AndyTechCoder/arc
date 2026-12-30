import type { WindowLayout } from './bridge'
import type { Folder, ID, Workspace } from './types'
import { descendants, locate, tabById } from './workspace'

export type FolderLayout = Pick<WindowLayout, 'folders' | 'collapsed' | 'peeked' | 'foldedGroups'>

// The extra listed rows belong to a particular window. They are references
// into the real tree, never copies and never children of a new folder.
export function listedChildren(data: Workspace, folder: Folder, layout: FolderLayout, active?: ID) {
  if (layout.folders[folder.id] ?? folder.open) return folder.children
  const shown = layout.peeked?.[folder.id] ?? []
  if (!active || shown.includes(active)) return shown
  return descendants(data, folder.children).includes(active) ? [...shown, active] : shown
}

// The dots tell us which folder offers Close This Folder, not which
// documents to close. A collapsed subtree can keep just one tab in sight
// while several more are open inside it.
export function openFolderPins(data: Workspace, layout: FolderLayout, spaceId: ID, id: ID, active?: ID) {
  const folder = data.items[id]
  if (folder?.kind !== 'folder' || (layout.folders[id] ?? folder.open)) return []
  const pos = locate(data, id, spaceId)
  if (pos?.spaceId !== spaceId || pos.zone !== 'pinned') return []
  const pins = descendants(data, folder.children).filter((key) => {
    const tab = tabById(data, key)
    return tab && !tab.sleeping
  })
  const held = new Set(layout.peeked?.[id])
  return pins.some((key) => key === active || held.has(key)) ? pins : []
}

export function setFolderOpen(
  data: Workspace,
  folder: Folder,
  layout: FolderLayout,
  open: boolean,
  active?: ID,
) {
  layout.folders[folder.id] = open
  if (!open && active && descendants(data, folder.children).includes(active))
    (layout.peeked ??= {})[folder.id] = [active]
  else if (layout.peeked) delete layout.peeked[folder.id]
}

export function clickFolder(data: Workspace, folder: Folder, layout: FolderLayout, active?: ID) {
  // A click on a folded folder with retained rows dismisses those rows
  // first. If one is still the current page it stays under the folder.
  const held = !!layout.peeked?.[folder.id]?.length
  setFolderOpen(data, folder, layout, !held && !(layout.folders[folder.id] ?? folder.open), active)
}

// Command Bar can jump through several folded ancestors. Leave every
// disclosure state alone and list the tab beneath the first closed one.
export function listCommandTab(data: Workspace, layout: FolderLayout, tab: ID, spaceId: ID) {
  let parent = locate(data, tab, spaceId)?.folderId
  let outer: ID | undefined
  while (parent) {
    const group = data.items[parent]
    if (group?.kind !== 'folder') break
    if (!(layout.folders[parent] ?? group.open)) outer = parent
    parent = locate(data, parent, spaceId)?.folderId
  }
  if (!outer) return
  const rows = ((layout.peeked ??= {})[outer] ??= [])
  if (!rows.includes(tab)) rows.push(tab)
}

export function setGroupFolded(layout: FolderLayout, id: ID, folded: boolean) {
  if (folded) (layout.foldedGroups ??= {})[id] = true
  else if (layout.foldedGroups?.[id]) {
    delete layout.foldedGroups[id]
    if (!Object.keys(layout.foldedGroups).length) delete layout.foldedGroups
  }
}

export function pruneListings(data: Workspace, layout: FolderLayout) {
  if (layout.foldedGroups) {
    const stale = new Set(Object.keys(layout.foldedGroups))
    for (const space of data.spaces) {
      if (!stale.size) break
      for (const id of space.today) {
        const group = tabById(data, id)?.todayGroup
        if (group) stale.delete(group.id)
        if (!stale.size) break
      }
    }
    for (const key of stale) delete layout.foldedGroups[key]
    if (!Object.keys(layout.foldedGroups).length) delete layout.foldedGroups
  }
  if (!layout.peeked) return
  for (const [id, rows] of Object.entries(layout.peeked)) {
    const folder = data.items[id]
    if (!Array.isArray(rows) || folder?.kind !== 'folder' || (layout.folders[id] ?? folder.open)) {
      delete layout.peeked[id]
      continue
    }
    const available = new Set(descendants(data, folder.children))
    const kept = Array.from(new Set(rows)).filter((key) => {
      if (!available.has(key)) return false
      const page = tabById(data, key)
      return page && !page.sleeping
    })
    if (!kept.length) delete layout.peeked[id]
    else if (kept.length !== rows.length) layout.peeked[id] = kept
  }
  if (!Object.keys(layout.peeked).length) delete layout.peeked
}
