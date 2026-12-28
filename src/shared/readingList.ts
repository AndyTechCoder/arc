import { webURL } from './webURL'

// The public fields correspond to chrome.readingList.ReadingListEntry.
// Keep additional document metadata local to the Profile.
export interface ReadingEntry {
  url: string
  title: string
  hasBeenRead: boolean
  creationTime: number
  lastUpdateTime: number
}

export interface SavedArticle extends ReadingEntry {
  seen: boolean
  firstReadTime: number
  titleUpdateTime: number
  estimatedReadSeconds: number
}

export const articleLimit = 30000

export function articleURL(value: string) {
  if (
    typeof value !== 'string' ||
    value.length > 8192 ||
    /[\p{Cc}\p{Bidi_Control}]/u.test(value) ||
    !URL.canParse(value)
  )
    throw Error('URL is not valid.')
  const url = webURL(value)
  if (!url || url.href.length > 8192) throw Error('URL is not supported.')
  return url.href
}

export function articleTitle(title: string) {
  if (typeof title !== 'string' || title.length > 8192) throw Error('Invalid reading list title.')
  return title
    .replace(/[\p{Cc}\p{Bidi_Control} ]+/gu, ' ')
    .replace(/^ | $/g, '')
    .toWellFormed()
}

export const articlePageSize = 80
export type ReadingOperation =
  | { kind: 'page'; hasBeenRead: boolean; offset: number; current?: string; markSeen?: boolean }
  | { kind: 'save'; url: string; title: string; icon?: string }
  | { kind: 'set'; url: string; hasBeenRead: boolean; revision: number }
  | { kind: 'remove'; url: string; revision: number }

export type ReadingReply = ReadingSnapshot | 'changed' | 'added' | 'existing' | 'done'
export type ArticleRow = ReadingEntry & { icon?: string }
export interface ReadingSnapshot {
  revision: number
  unread: number
  read: number
  entries: ArticleRow[]
  current?: 'read' | 'unread'
}
