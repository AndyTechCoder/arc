import type { FolderLayout } from './folderListing'
import { current, isDraft } from 'immer'
import { readArchive } from './archivePatches'
import type { ArchiveEntry, ArchiveFolder, Folder, ID, Position, Workspace } from './types'
import { listAt, locate, restoredPin } from './workspace'

// Restore Last Closed Tab keeps only the folder structure in this window.
// The children are ordinary Archive rows with their own lifetime. No URL,
// history, live feed, or tab is retained here if a user clears the Archive.
export interface ClosedFolder {
  from: Position
  profileId: ID
  when: number
  folders: Folder[]
  expanded: Record<ID, boolean>
}

export function rememberFolder(
  data: Workspace,
  id: ID,
  spaceId: ID,
  layout: Pick<FolderLayout, 'folders'>,
): ClosedFolder | undefined {
  const from = locate(data, id, spaceId)
  const space = data.spaces.find((space) => space.id === from?.spaceId)
  if (!space || !from || from.zone !== 'pinned') return
  const folders: Folder[] = []
  const expanded: Record<ID, boolean> = {}
  function visit(id: ID) {
    const item = data.items[id]
    if (item?.kind !== 'folder' || item.github) return false
    const saved: Folder = { ...item, children: [] }
    folders.push(saved)
    if (layout.folders[id] !== undefined) expanded[id] = layout.folders[id]
    saved.children = item.children.filter(visit)
    return true
  }
  if (!visit(id)) return
  return { from, profileId: space.profileId, folders, expanded, when: Date.now() }
}

export function canReopenFolder(data: Workspace, record: ClosedFolder) {
  return (
    data.spaces.some(
      (space) => space.id === record.from.spaceId && space.profileId === record.profileId,
    ) && record.folders.every((folder) => !data.items[folder.id])
  )
}

export function reopenFolder(data: Workspace, record: ClosedFolder) {
  if (!canReopenFolder(data, record)) return
  const from = { ...record.from }
  // Don't reparent a folder into another Space or Profile, even if a
  // sync or another window has moved one of the original ancestors.
  if (from.folderId && locate(data, from.folderId, from.spaceId)?.spaceId !== from.spaceId) {
    delete from.folderId
    delete from.index
  }
  const list = listAt(data, from)
  if (!list) return
  const root = record.folders[0].id
  for (const folder of record.folders)
    data.items[folder.id] = { ...folder, children: [...folder.children] }
  list.splice(from.index ?? list.length, 0, root)
  return root
}

// Some versions of Arc write separate list records alongside their
// children. A child can precede its container, even at the same timestamp.
export function archivedFolderToReopen(data: Workspace, profileId: ID, latest?: ArchiveEntry) {
  const folders = data.archiveFolders
  if (!folders?.length) return
  const first = folders.find((item) => item.profileId === profileId)
  if (!first) return
  const child = latest && latest.profileId === profileId && latest.when > first.when ? latest : first
  let root = 'tab' in child ? undefined : child
  let parent = child.from.folderId
  if (!parent) return root
  const byId = new Map(folders.map((row) => [row.id, row]))
  for (let depth = 0; parent && depth < 64; depth++) {
    const row = byId.get(parent)
    if (!row || row.profileId !== profileId || row.from.spaceId !== child.from.spaceId) break
    root = row
    parent = row.from.folderId
  }
  return root && { id: root.id, when: child.when }
}

// Rebuild a list from its still-present rows. Library restores all its
// pins asleep. Restore Last Closed Tab puts back only the folder structure,
// leaving ⇧⌘T free to restore subsequent rows individually in their slots.
export function restoreArchivedFolder(data: Workspace, id: ID, profileId: ID, withTabs: boolean) {
  if (!data.archiveFolders?.length) return
  const folders = isDraft(data.archiveFolders) ? current(data.archiveFolders) : data.archiveFolders
  const root = folders.find((r) => r.id === id && r.profileId === profileId)
  if (!root) return
  const space =
    data.spaces.find((s) => s.id === root.from.spaceId && s.profileId === profileId) ??
    data.spaces.find((s) => s.profileId === profileId)
  if (!space) return
  const from: Position = { spaceId: space.id, zone: 'pinned' }
  const parent = root.from.folderId
  if (
    parent &&
    data.items[parent]?.kind === 'folder' &&
    locate(data, parent, space.id)?.spaceId === space.id
  ) {
    from.folderId = parent
    from.index = root.from.index
  }
  const list = listAt(data, from)
  if (!list) return
  let level = 0
  for (let next = from.folderId; next; next = locate(data, next, space.id)?.folderId) {
    if (++level > 128) return
  }

  type Row = ArchiveFolder | ArchiveEntry
  const source = root.from.spaceId
  const children = new Map<ID, Row[]>()
  function attach(row: Row) {
    const key = row.from.folderId
    if (!key || row.from.spaceId !== source || row.profileId !== profileId) return
    const rows = children.get(key)
    if (rows) rows.push(row)
    else children.set(key, [row])
  }
  const archive = readArchive(data)
  for (const folder of folders) attach(folder)
  for (const tab of archive) attach(tab)

  // Plan the insertion before making any changes. A collision, a cycle
  // or an over-deep destination leaves the entire Archive intact.
  const queued = [{ item: root, depth: level }]
  const pending = new Map<ID, number>()
  const restored = new Map<ID, Folder>()
  const ids = new Set<ID>()
  for (const { item, depth } of queued) {
    if (depth > 128 || ids.has(item.id) || item.id in data.items) return
    ids.add(item.id)
    const folder: Folder = {
      id: item.id,
      kind: 'folder',
      name: item.name,
      open: item.open,
      icon: item.icon,
      children: [],
    }
    restored.set(item.id, folder)
    const rows = children.get(item.id)
    if (!rows) continue
    if (depth >= 128) return
    rows.sort((a, b) => (a.from.index ?? Infinity) - (b.from.index ?? Infinity))
    for (const [order, row] of rows.entries()) {
      if ('tab' in row) {
        if (row.tab.id in data.items || ids.has(row.tab.id) || pending.has(row.id)) return
        ids.add(row.tab.id)
        pending.set(row.id, order)
        if (withTabs) folder.children.push(row.tab.id)
      } else {
        folder.children.push(row.id)
        queued.push({ item: row, depth: depth + 1 })
      }
    }
  }

  for (const folder of restored.values()) data.items[folder.id] = folder
  list.splice(from.index ?? list.length, 0, root.id)
  space.collapsed = false
  if (pending.size) {
    const next: ArchiveEntry[] = []
    for (const entry of archive) {
      const order = pending.get(entry.id)
      if (order === undefined) next.push(entry)
      else if (withTabs) data.items[entry.tab.id] = restoredPin(entry.tab)
      else next.push({ ...entry, folderOrder: order })
    }
    data.archive = next
  }
  const remaining = folders.filter((row) => !restored.has(row.id))
  if (remaining.length) data.archiveFolders = remaining
  else delete data.archiveFolders
  return space.id
}
