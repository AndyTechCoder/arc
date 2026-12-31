import type { ID, Workspace } from './types'
import { webURL } from './webURL'
import { descendants, tabById } from './workspace'

// Pins use their saved homes, even after a redirect. Optionally add the
// current HTTPS origins of Today tabs, with pins taking precedence. Never
// replay a private path, query or fragment or consult cookies or history.
export function signInSites(
  data: Workspace,
  profileId: ID,
  includeToday = false,
  bookmarks: readonly string[] = [],
) {
  const sites = new Map<string, 'pinned' | 'today' | 'bookmark'>()
  const profile = data.profiles.find((item) => item.id === profileId)
  if (!profile) return sites
  const visit = (id: ID, source: 'pinned' | 'today') => {
    for (const page of tabById(data, id)?.pages ?? []) {
      const url = webURL(source === 'pinned' && page.home ? page.home.url : page.url)
      if (url?.protocol === 'https:' && !sites.has(url.origin)) sites.set(url.origin, source)
    }
  }
  const spaces = data.spaces.filter((space) => space.profileId === profileId)
  for (const id of profile.favorites) visit(id, 'pinned')
  for (const space of spaces) {
    for (const id of descendants(data, space.pinned)) visit(id, 'pinned')
  }
  if (includeToday) {
    for (const space of spaces) {
      for (const id of space.today) visit(id, 'today')
    }
  }
  for (const origin of bookmarks) {
    if (sites.has(origin)) continue
    const site = webURL(origin)
    if (site?.protocol === 'https:' && site.origin === origin) sites.set(origin, 'bookmark')
  }
  return sites
}
