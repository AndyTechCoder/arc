import type { ID, Workspace } from './types'
import { webURL } from './webURL'
import { descendants, tabById } from './workspace'

// Build the list only from the destination Profile's current pins. A pin
// may have navigated away from home, including to a sign-in redirect.
// Never offer the redirect or replay a private path, query or fragment.
export function pinnedOrigins(data: Workspace, profileId: ID) {
  const profile = data.profiles.find((item) => item.id === profileId)
  const sites = new Set<string>()
  if (!profile) return sites
  const visit = (id: ID) => {
    for (const page of tabById(data, id)?.pages ?? []) {
      const url = webURL((page.home ?? page).url)
      if (url?.protocol === 'https:') sites.add(url.origin)
    }
  }
  profile.favorites.forEach(visit)
  for (const space of data.spaces) {
    if (space.profileId !== profileId) continue
    descendants(data, space.pinned).forEach(visit)
  }
  return sites
}
