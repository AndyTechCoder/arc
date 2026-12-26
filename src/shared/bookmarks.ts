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
  | { kind: 'icons'; ids: string[] }
  | { kind: 'arrange'; ids: string[]; destination: BookmarkPosition | null; revision: number }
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
  icons?: Record<string, string>
  skipped?: number
  changedIds?: string[]
}

// Bookmark files can contain ICON and ICON_URI attributes. Only keep a
// bounded inline PNG with an ordinary favicon-sized IHDR. A remote
// address, SVG or other active content must never enter the icon cache.
export const bookmarkIconBudget = 12 * 1024 * 1024
export function bookmarkPNG(value: unknown): value is string {
  const marker = 'data:image/png;base64,'
  if (typeof value !== 'string' || value.length > marker.length + 43692 || !value.startsWith(marker))
    return false
  const body = value.slice(marker.length)
  if (body.length < 44 || body.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) return false
  const header = atob(body.slice(0, 32))
  if (header.slice(0, 16) !== '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR') return false
  for (const start of [16, 20]) {
    if (header.slice(start, start + 3) !== '\x00\x00\x00') return false
    const size = header.charCodeAt(start + 3)
    if (!size || size > 128) return false
  }
  return true
}
