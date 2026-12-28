import type { ImportItem } from './transfer'
import type { ID, Tab } from './types'

type SourceTab = Extract<ImportItem, { type: 'tab' }>
type Location = { id: ID; profile: ID; page?: ID }

// A split names the group first, then its child pages in pane order.
export function sourcePageId(tab: SourceTab, index: number) {
  const ids = tab.sourceIds ?? []
  return ids.length === tab.pages.length
    ? ids[index]
    : ids.length === tab.pages.length + 1
      ? ids[index + 1]
      : undefined
}

// An opener may follow its child in a different folder or be another
// pane in the same split. Resolve references only after allocating fresh
// IDs for the whole import. Never consult pre-existing tabs for a match.
export function importOpeners(key: (id: string) => string = (id) => id) {
  const mapped = new Map<string, Location>()
  const ambiguous = new Set<string>()
  const links: { tab: Tab; index: number; source: string; profile: ID }[] = []
  function remember(raw: string, target: Location) {
    const id = key(raw)
    if (!id || ambiguous.has(id)) return
    const old = mapped.get(id)
    if (old && (old.id !== target.id || old.page !== target.page)) {
      mapped.delete(id)
      ambiguous.add(id)
    } else mapped.set(id, target)
  }
  function record(source: SourceTab, tab: Tab, profile: ID) {
    const ids = source.sourceIds ?? []
    if (ids.length && ids.length !== source.pages.length) remember(ids[0], { id: tab.id, profile })
    for (const [index, page] of tab.pages.entries()) {
      const raw = sourcePageId(source, index)
      if (raw) remember(raw, { id: tab.id, profile, page: page.id })
      const ref = source.pages[index]?.referrer
      if (ref) links.push({ tab, index, profile, source: key(ref) })
    }
    if (source.referrer) links.push({ tab, index: -1, profile, source: key(source.referrer) })
  }
  function resolve() {
    for (const { tab, index, profile, source } of links) {
      const ref = mapped.get(source)
      if (!ref || ref.profile !== profile) continue
      if (index < 0 && ref.id !== tab.id) tab.referrerId = ref.id
      const page = index < 0 ? (tab.pages.length === 1 ? tab.pages[0] : undefined) : tab.pages[index]
      if (page && ref.page && page.id !== ref.page && !page.referrerPageId)
        page.referrerPageId = ref.page
    }
  }
  return { mapped, record, resolve }
}
