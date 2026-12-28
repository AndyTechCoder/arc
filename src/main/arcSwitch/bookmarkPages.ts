import type { ImportItem } from '../../shared/transfer'
import type { Page } from '../../shared/types'
import { bookmarkURL, bookmarkView } from '../../shared/webUI'

export type StagedBookmarks = {
  items: ImportItem[]
  icons?: ReadonlyMap<string, string>
  pages?: Map<string, Page[]>
}

function pointTo(page: Page, folder: string) {
  const url = bookmarkURL(folder)
  if (page.home?.url === page.url) page.home.url = url
  page.url = url
}

// Chromium's numeric bookmark IDs are only meaningful inside the
// source Profile. Start on the manager landing page even if the same
// number happens to exist in the new Profile.
export function stageBookmarkPage(page: Page, collection?: StagedBookmarks) {
  if (!page.url.startsWith('arc://bookmarks/?id=')) return
  const source = bookmarkView(page.url)?.folder
  pointTo(page, '1')
  if (!source || !collection) return
  const pages = (collection.pages ??= new Map())
  const group = pages.get(source)
  if (group) group.push(page)
  else pages.set(source, [page])
}

// The bookmark import reports actual folder IDs, including permanent
// roots. Missing or ambiguous source IDs never receive a callback.
export function restoreBookmarkPages(collection: StagedBookmarks, source: string, folder: string) {
  const pages = collection.pages?.get(source)
  if (pages) for (const page of pages) pointTo(page, folder)
}
