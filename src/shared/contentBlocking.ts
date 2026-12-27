import type { Preferences } from './types'
import { filterSources, type FilterCategory, type FilterSource } from './filterSources'

export type BlockingSwitch = 'blockAds' | 'blockTrackers' | 'blockCookieBanners'
export const switchFor: Record<FilterCategory, BlockingSwitch> = {
  ads: 'blockAds',
  regional: 'blockAds',
  trackers: 'blockTrackers',
  cookies: 'blockCookieBanners',
}
export function chosen(prefs: Preferences, source: FilterSource) {
  return prefs.filterLists?.[source.id] ?? source.urls.length === 0
}
export function setBlocking(prefs: Preferences, group: BlockingSwitch, value: boolean) {
  prefs[group] = value
  if (value && !filterSources.some((s) => switchFor[s.category] === group && chosen(prefs, s))) {
    for (const s of filterSources)
      if (!s.urls.length && switchFor[s.category] === group) {
        if (prefs.filterLists) delete prefs.filterLists[s.id]
      }
  }
}
export function setList(prefs: Preferences, source: FilterSource, enabled: boolean) {
  const group = switchFor[source.category]
  prefs.filterLists ??= {}
  if (enabled === (source.urls.length === 0)) delete prefs.filterLists[source.id]
  else prefs.filterLists[source.id] = enabled
  if (enabled) prefs[group] = true
  else if (!filterSources.some((s) => switchFor[s.category] === group && chosen(prefs, s)))
    prefs[group] = false
}
export function applies(prefs: Preferences, source: FilterSource, allowSite: boolean) {
  return (
    (source.category === 'cookies' || allowSite) &&
    prefs[switchFor[source.category]] &&
    chosen(prefs, source)
  )
}

// Arc records one set of enabled IDs. Restore the whole selection
// together, after every requested filter is ready on this computer.
export function restoreBlockLists(prefs: Preferences, ids: string[]) {
  const enabled = new Set(ids)
  if (ids.length !== enabled.size || ids.some((id) => !filterSources.some((s) => s.id === id)))
    throw Error('Check the filter list selection again.')
  prefs.filterLists = {}
  for (const source of filterSources) setList(prefs, source, enabled.has(source.id))
}

export function activeBlockLists(prefs: Preferences) {
  return filterSources.filter((source) => applies(prefs, source, true)).map((source) => source.id)
}

// IDs cover localized store titles. Match common unpacked builds by exact name.
const blockerIds = new Set([
  'cjpalhdlnbpafiamejdnhcphjbkeiagm',
  'amgmhmoikcefmalfmbpkpnnpebhmhfnd',
  'gekoepiplklhniacchbbgbhilidiojmb',
  'jhkhlgaomejplkanglolfpcmfknnomle',
  'ojjjflcdgjegkdcojbahlbgeiinpbfgf',
  'onomjaelhagjjojbkcafidnepbfkpnee',
  'ggdpplfehdighdpleoegjefnpefgpgfh',
  'gekdekpbfehejjiecgonmgmepbdnaggp',
  'pmekfefnodgilnnjcfkkdjlebokonhpm',
  'bkkbcggnhapdmkeljlodobbkopceiche',
  'lgblnfidahcdcjddiepkckcfdhpknnjh',
  'ohahllgiabjaoigichmmfljhkcfikeof',
  'gighmmpiobklfepjocnamgkkbiglidom',
  'bgnkhhnnamicmpeenaelnjfhikgbkllg',
  'ddkjiahejlhfcafbddmgiahcphecmpfh',
  'pkehgijcmpdhfbdbbnkijodmdjhbjlgp',
  'mlomiejdfkolichcflejclcbmpeaniij',
  'aemffjkmgcepimloclpkecifcnipnodh',
  'cfhdojbkjhnklbpkdaibdccddilifddb',
])
export function knownBlocker(item: { id: string; name: string }) {
  return (
    blockerIds.has(item.id) ||
    /^(?:uBlock Origin(?: Lite)?|AdBlock|Adblock Plus|AdGuard AdBlocker|AdBlocker Ultimate|Privacy Badger|Ghostery – Privacy Ad Blocker)$/i.test(
      item.name,
    )
  )
}

// The cookie-banner filter is independent of ad and tracker protection.
// Keep dismissal local to the same set of blockers, regardless of load
// order. Newly installed extensions deserve a fresh choice.
export function blockerCombination(
  prefs: Pick<Preferences, 'blockAds' | 'blockTrackers'>,
  selected: string | undefined,
  items: readonly { id: string }[],
) {
  const active = new Set(items.map((item) => item.id))
  if (!selected && (prefs.blockAds || prefs.blockTrackers)) active.add('built-in')
  return active.size > 1 ? [...active].sort().join('/') : undefined
}
