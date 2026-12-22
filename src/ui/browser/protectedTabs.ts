import { tabsForPages } from '../../shared/pageRetention'
import { findPage } from '../../shared/workspace'
import { current, get } from '../store'

export function protectedHere(state = get(), keepCurrent = true) {
  const protectedIds = new Set(state.multi)
  const { tab } = current(state)
  if (tab && keepCurrent) protectedIds.add(tab.id)
  for (const share of state.sharing) {
    for (const id of [share.requestingPage, share.sharedPage]) {
      if (!id) continue
      const target =
        findPage(state.data, id)?.tab.id ?? (state.peek?.id === id ? state.peekOwner : undefined)
      if (target) protectedIds.add(target)
    }
  }
  for (const owner of Object.keys(state.parked)) protectedIds.add(owner)
  const playing = new Set<string>()
  for (const [id, runtime] of Object.entries(state.awake)) {
    if (runtime.audible || runtime.media?.playing || runtime.media?.pip || runtime.media?.call)
      playing.add(id)
  }
  for (const id of tabsForPages(state.data, playing)) protectedIds.add(id)
  return protectedIds
}
