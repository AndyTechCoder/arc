// Chromium bookmarks belong to one local Profile. A sidebar pin is a
// separate browser object, even when both were made from the same link.
export const bookmarkRoots = [
  { id: '1', folderType: 'bookmarks-bar', title: 'Bookmarks bar' },
  { id: '2', folderType: 'other', title: 'Other bookmarks' },
  { id: '3', folderType: 'mobile', title: 'Mobile bookmarks' },
] as const
export type BookmarkRoot = (typeof bookmarkRoots)[number]['folderType']
export type BookmarkDates = {
  dateAdded?: number
  dateLastUsed?: number
  dateGroupModified?: number
}
export interface BookmarkNode extends BookmarkDates {
  id: string
  title: string
  parentId?: string
  index?: number
  url?: string
  folderType?: BookmarkRoot
  syncing: false
  children?: BookmarkNode[]
}
export interface BookmarkSnapshot {
  root: BookmarkNode
  revision: number
}
export interface BookmarkPosition {
  parentId?: string
  index?: number
}
export type BookmarkChange = { title?: string; url?: string }
export type BookmarkEdit =
  | { kind: 'create'; entry: BookmarkPosition & BookmarkChange }
  | { kind: 'update'; id: string; changes: BookmarkChange }
  | { kind: 'move'; id: string; destination: BookmarkPosition }
  | { kind: 'remove' | 'removeTree'; id: string }
export type BookmarkEvent =
  | { type: 'onCreated'; args: [string, BookmarkNode] }
  | { type: 'onRemoved'; args: [string, { parentId: string; index: number; node: BookmarkNode }] }
  | {
      type: 'onMoved'
      args: [string, { oldParentId: string; oldIndex: number; parentId: string; index: number }]
    }
  | { type: 'onChanged'; args: [string, { title: string; url?: string }] }
  | { type: 'onChildrenReordered'; args: [string, { childIds: string[] }] }
  | { type: 'onImportBegan' | 'onImportEnded'; args: [] }

export const bookmarkLimit = 60_000
export const bookmarkDepth = 64
export function bookmarkTitle(raw: string) {
  return raw.replace(/[\x00-\x1f\u007f\u2028\u2029]/g, ' ').slice(0, 4096)
}
export function bookmarkKey(value: unknown): value is string {
  return typeof value === 'string' && /^(?:0|[1-9]\d{0,14})$/.test(value)
}
export function bookmarkWords(query: string) {
  return Array.from(query.toLowerCase().matchAll(/"([^"]+)"|[^\s"]+/gu), (match) => match[1] ?? match[0])
}
export function matchesBookmark(item: Pick<BookmarkNode, 'title' | 'url'>, words: string[]) {
  if (!words.length) return true
  const label = item.title.toLowerCase()
  const url = item.url?.toLowerCase()
  return words.every((word) => label.includes(word) || !!url?.includes(word))
}

export type BookmarkOperation =
  | { kind: 'read' }
  | { kind: 'edit'; edits: BookmarkEdit[]; revision: number }
  | { kind: 'copy'; ids: string[]; destination: BookmarkPosition; revision: number }
  | { kind: 'sort'; parentId: string; revision: number }
  | { kind: 'undo'; revision: number }
  | { kind: 'import'; revision: number }
  | { kind: 'export' }
  | { kind: 'used'; id: string; url: string }

export interface BookmarkReply {
  snapshot?: BookmarkSnapshot
  canceled?: boolean
  imported?: number
  skipped?: number
  changedIds?: string[]
}
