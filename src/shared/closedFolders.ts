import type { FolderLayout } from './folderListing'
import type { Folder, ID, Position, Workspace } from './types'
import { listAt, locate } from './workspace'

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
