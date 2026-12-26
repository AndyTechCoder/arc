import type { ID, Workspace } from './types'
import { historySite } from './historySite'
import { builtinSiteName } from './search'
import { hostOf } from './urls'
import { MAX_FAVORITES, openTab, tabById, tabsIn } from './workspace'

export type SuggestedZone = 'favorites' | 'pinned'

export function suggestedTabs(data: Workspace, profileId: ID, sites: string[]) {
  const profile = data.profiles.find((p) => p.id === profileId)
  if (!profile || !sites.length) return
  const spaces = data.spaces.filter((s) => s.profileId === profileId)
  if (!spaces.length) return
  const seen = new Set<string>()
  for (const [index, space] of spaces.entries()) {
    for (const id of tabsIn(data, space, false, index === 0)) {
      for (const page of tabById(data, id)!.pages) {
        seen.add(hostOf(page.url))
        if (page.home) seen.add(hostOf(page.home.url))
      }
    }
  }
  const offered = []
  for (const url of sites) {
    const site = historySite(url)
    if (!site || site.url !== url || seen.has(site.key)) continue
    seen.add(site.key)
    offered.push({ url, name: builtinSiteName(site.key) || site.key, host: new URL(url).hostname })
    if (offered.length === 12) break
  }
  if (!offered.length) return
  return { profile, spaces, offered, slots: MAX_FAVORITES - profile.favorites.length }
}

// Validate the whole choice before insertion. Never fall through to
// Today if another window filled the last slot or moved the Space.
export function addSuggestedTabs(
  data: Workspace,
  profileId: ID,
  spaceId: ID,
  sites: string[],
  choices: ReadonlyMap<string, SuggestedZone>,
) {
  const plan = suggestedTabs(data, profileId, sites)
  if (!plan || !choices.size || !plan.spaces.some((s) => s.id === spaceId)) return false
  let slots = plan.slots
  for (const [url, zone] of choices) {
    if (!plan.offered.some((row) => row.url === url)) return false
    if (zone === 'favorites') {
      if (--slots < 0) return false
    } else if (zone !== 'pinned') return false
  }
  for (const { url, name } of plan.offered) {
    const zone = choices.get(url)
    if (zone) openTab(data, url, { zone, spaceId }, name, false).sleeping = true
  }
  return true
}
