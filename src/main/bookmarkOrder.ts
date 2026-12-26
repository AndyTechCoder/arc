import {
  bookmarkDepth,
  bookmarkLimit,
  type BookmarkEvent,
  type BookmarkNode,
  type BookmarkPosition,
} from '../shared/bookmarks'
import { bookmarkAncestors, distinctBookmarks, indexBookmarks } from '../shared/bookmarkTree'

type Slot = { id: string; parentId: string; index: number }

// Observers applying each move expect indices as they would be *at that
// step*. Keep the moving gap and only the later selected items' positions.
// Never splice or rewrite a whole folder repeatedly for these notifications.
function moves(rows: BookmarkNode[], parentId: string, gap: number) {
  const events: BookmarkEvent[] = []
  const positions = rows.map((node) => node.index!)
  for (let i = 0; i < rows.length; i++) {
    const oldIndex = positions[i]
    const oldParentId = rows[i].parentId!
    const index = gap - Number(oldParentId === parentId && oldIndex < gap)
    gap = index + 1
    if (index === oldIndex && oldParentId === parentId) continue
    for (let j = i + 1; j < rows.length; j++) {
      if (rows[j].parentId === oldParentId && positions[j] > oldIndex) positions[j]--
      if (rows[j].parentId === parentId && positions[j] >= index) positions[j]++
    }
    events.push({ type: 'onMoved', args: [rows[i].id, { oldParentId, oldIndex, parentId, index }] })
  }
  return events
}

export function bookmarkOrder(root: BookmarkNode, ids: string[], destination: BookmarkPosition | null) {
  if (!Array.isArray(ids) || !ids.length || ids.length > bookmarkLimit)
    throw Error('Choose bookmarks to move or delete.')
  const tree = indexBookmarks(root)
  const rows = distinctBookmarks(
    tree,
    [...new Set(ids)].map((id) => {
      const row = tree.get(id)
      if (!row || !row.parentId || row.folderType)
        throw Error('Choose bookmarks outside the root folders.')
      return row
    }),
  )
  const selected = new Set(rows.map((item) => item.id))
  const parents = new Set(rows.map((item) => item.parentId!))
  const slots: Slot[] = []
  const removed: string[] = []
  let events: BookmarkEvent[] = []
  let target: string | undefined
  let gap = 0
  if (destination !== null) {
    const folder = tree.get(destination?.parentId ?? '')
    if (!folder?.children || folder.id === '0') throw Error('Choose a destination folder.')
    const path = bookmarkAncestors(tree, folder.id)
    if (selected.has(folder.id) || path.some((n) => selected.has(n.id)))
      throw Error("Can't move a folder to itself or its descendants.")
    const check = (item: BookmarkNode, level: number) => {
      if (level > bookmarkDepth) throw Error('Too many nested bookmark folders.')
      item.children?.forEach((child) => check(child, level + 1))
    }
    rows.forEach((item) => check(item, path.length + 1))
    gap = destination.index === undefined ? folder.children.length : destination.index
    if (!Number.isSafeInteger(gap) || gap < 0 || gap > folder.children.length)
      throw Error('Index out of bounds.')
    target = folder.id
    parents.add(target)
    if (rows.length <= 256) events = moves(rows, target, gap)
  } else {
    function forget(item: BookmarkNode) {
      removed.push(item.id)
      item.children?.forEach(forget)
    }
    rows.forEach(forget)
    if (removed.length <= 256) {
      // Descending slots leave the next removal's index valid.
      const lastFirst = rows.slice().sort((a, b) => b.index! - a.index!)
      for (const { parentId, index, ...node } of lastFirst) {
        events.push({ type: 'onRemoved', args: [node.id, { node, parentId: parentId!, index: index! }] })
      }
    }
  }

  for (const parentId of parents) {
    const original = tree.get(parentId)!.children!
    let index = 0
    const put = (item: BookmarkNode) => {
      if (item.parentId !== parentId || item.index !== index)
        slots.push({ id: item.id, parentId, index })
      index++
    }
    for (let i = 0; i <= original.length; i++) {
      if (parentId === target && i === gap) rows.forEach(put)
      if (i < original.length && !selected.has(original[i].id)) put(original[i])
    }
  }
  if (!removed.length && !slots.length) {
    parents.clear()
    events = []
  } else if (!events.length) {
    events = [
      { type: 'onImportBegan', args: [] },
      { type: 'onImportEnded', args: [] },
    ]
  }
  return { parents, slots, removed, events }
}
