import {
  bookmarkWords,
  matchesBookmark,
  type BookmarkEdit,
  type BookmarkNode,
  type BookmarkPosition,
} from './bookmarks'

export function indexBookmarks(root?: BookmarkNode) {
  const tree = new Map<string, BookmarkNode>()
  function visit(item: BookmarkNode) {
    tree.set(item.id, item)
    item.children?.forEach(visit)
  }
  if (root) visit(root)
  return tree
}
export type BookmarkIndex = ReturnType<typeof indexBookmarks>

export function bookmarkAncestors(tree: BookmarkIndex, id?: string) {
  const path: BookmarkNode[] = []
  let next = id ? tree.get(id) : undefined
  while (next?.parentId && next.parentId !== '0') {
    next = tree.get(next.parentId)
    if (next) path.unshift(next)
  }
  return path
}

export function shownBookmarks(tree: BookmarkIndex, folder: string, query: string) {
  const words = bookmarkWords(query).slice(0, 128)
  if (!words.length) return tree.get(folder)?.children ?? []
  return [...tree.values()].filter(
    (item) => item.parentId && !item.folderType && matchesBookmark(item, words),
  )
}

// A range in search can contain both a folder and one of its contents.
export function distinctBookmarks(tree: BookmarkIndex, items: BookmarkNode[]) {
  const set = new Set(items.map((item) => item.id))
  return items.filter(
    (item) => !bookmarkAncestors(tree, item.id).some((ancestor) => set.has(ancestor.id)),
  )
}

export function bookmarkMoves(
  tree: BookmarkIndex,
  rows: BookmarkNode[],
  destination: BookmarkPosition,
): BookmarkEdit[] {
  const parent = tree.get(destination.parentId ?? '')
  if (!parent?.children || parent.id === '0') return []
  const reduced = distinctBookmarks(tree, rows)
  const ids = new Set(reduced.map((item) => item.id))
  if (ids.has(parent.id) || bookmarkAncestors(tree, parent.id).some((ancestor) => ids.has(ancestor.id)))
    return []
  // Resolve the moving gap by its next surviving neighbor. Its index can
  // change on every step when moving several siblings in one transaction.
  const order = parent.children.map((item) => item.id)
  const next = order.slice(destination.index ?? order.length).find((id) => !ids.has(id))
  return reduced.map(({ id }) => {
    const index = next ? order.indexOf(next) : order.length
    const old = order.indexOf(id)
    if (old !== -1) order.splice(old, 1)
    order.splice(old >= 0 && old < index ? index - 1 : index, 0, id)
    return { kind: 'move', id, destination: { parentId: parent.id, index } }
  })
}
