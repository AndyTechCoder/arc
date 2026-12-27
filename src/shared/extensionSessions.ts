import type { ArchiveEntry, ID } from './types'
import { webURL } from './webURL'
import { activePage } from './workspace'

export const maxSessionResults = 25

export function sessionLimit(filter: unknown) {
  if (filter === undefined) return maxSessionResults
  if (!filter || typeof filter !== 'object' || Array.isArray(filter))
    throw Error('Invalid session filter.')
  const { maxResults = maxSessionResults } = filter as { maxResults?: unknown }
  if (
    typeof maxResults !== 'number' ||
    !Number.isInteger(maxResults) ||
    maxResults < 0 ||
    maxResults > maxSessionResults
  )
    throw Error('maxResults must be an integer from 0 to 25.')
  return maxResults
}

// A split is one Archive entry. Restoring it will open every pane, so
// even a single local document makes the whole entry ineligible.
export function recentEntries(archive: readonly ArchiveEntry[], profile: ID) {
  const recent: ArchiveEntry[] = []
  for (const row of archive) {
    if (
      row.profileId !== profile ||
      (row.reason !== 'closed' && row.reason !== 'cleared' && row.reason !== 'auto') ||
      !row.tab.pages.length ||
      !row.tab.pages.every((p) => webURL(p.url))
    )
      continue
    recent.push(row)
    if (recent.length === maxSessionResults) break
  }
  return recent
}

export function sessionPreview(
  row: ArchiveEntry,
  sessionId: string,
  readable: (url: string) => boolean,
) {
  const page = activePage(row.tab)
  return {
    lastModified: Math.trunc(row.when / 1000),
    tab: {
      sessionId,
      active: false,
      index: Math.max(0, row.from.index ?? 0),
      pinned: row.from.zone !== 'today',
      // A favicon in an Arc backup can contain the entire image. Only
      // return an ordinary web URL the extension is also allowed to see.
      ...(readable(page.url)
        ? {
            url: page.url,
            title: page.title || page.url,
            ...(page.favicon && webURL(page.favicon) && readable(page.favicon)
              ? { favIconUrl: page.favicon }
              : {}),
          }
        : {}),
    },
  }
}
