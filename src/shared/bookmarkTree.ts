import { bookmarkWords, matchesBookmark, type BookmarkNode } from './bookmarks'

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
