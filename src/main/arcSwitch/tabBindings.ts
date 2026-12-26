import { dict, list, string, type Dict } from '../../shared/arcFormat'
import type { ImportItem, ImportSpace } from '../../shared/transfer'
import { webURL } from '../../shared/urls'
import { itemKey, type ArcWindow } from './layout'
import { profileDirectory } from './profiles'

// Arc maps a sidebar item inside a specific regular window and Profile to
// a local Chromium tab number. This file contains references, not the
// addresses. Never use a number on its own or fall back to another Profile.
type Binding = { window: string; item: string; tab: number }
export function readBindings(source: Dict, windows: ArcWindow[]) {
  const profiles = new Map<string, Binding[]>()
  const records = list(dict(source.mapping).keysToValues)
  if (records.length % 2 || records.length > 200_000) return profiles
  const regular = new Set(windows.map((w) => w.id).filter(Boolean))
  if (!regular.size) return profiles
  for (let i = 0; i < records.length; i += 2) {
    const key = dict(records[i])
    const browser = dict(key.browser)
    const window = itemKey(string(browser.windowID))
    const context = dict(browser.contextID)
    const item = itemKey(string(key.itemId))
    const tab = records[i + 1]
    if (
      !regular.has(window) ||
      !item ||
      item.length > 256 ||
      typeof tab !== 'number' ||
      !Number.isSafeInteger(tab) ||
      tab <= 0 ||
      tab > 0x7fffffff
    )
      continue
    if (Object.entries(context).some(([k, v]) => k !== 'profile' && v !== false)) continue
    const raw = context.profile
    const profile = dict(raw)
    if (!raw || (Object.hasOwn(profile, 'default') && (profile.default !== true || profile.custom)))
      continue
    const directory = profileDirectory(raw)
    if (!directory) continue
    const group = profiles.get(directory) ?? []
    group.push({ window, item, tab })
    profiles.set(directory, group)
  }
  return profiles
}

type SourceTab = Extract<ImportItem, { type: 'tab' }>
export function sourcePageKey(tab: SourceTab, index: number) {
  const ids = tab.sourceIds ?? []
  // A split names the group first, then its child pages in pane order.
  const key =
    ids.length === tab.pages.length
      ? ids[index]
      : ids.length === tab.pages.length + 1
        ? ids[index + 1]
        : undefined
  return key ? itemKey(key) : ''
}

function eachTab(spaces: ImportSpace[], accept: (tab: SourceTab) => void) {
  function visit(items: ImportItem[]) {
    for (const row of items) {
      if (row.type === 'group') visit(row.children)
      else accept(row)
    }
  }
  visit(spaces[0]?.favorites ?? [])
  for (const space of spaces) {
    visit(space.pinned)
    visit(space.today)
  }
}

// A Split has one place in the tab list. Resolve both the group ID and
// individual web pane IDs, once, in the original Profile. Do not guess by
// address or attach a switch to an ID shared by two imported rows.
export function boundSwitches(switches: Map<string, number[]> | undefined, spaces: ImportSpace[]) {
  const matched = new Map<SourceTab, number[]>()
  if (!switches?.size) return matched
  const owners = new Map<string, SourceTab | null>()
  function claim(key: string, row: SourceTab) {
    if (switches!.has(key)) owners.set(key, owners.has(key) ? null : row)
  }
  eachTab(spaces, (row) => {
    const ids = row.sourceIds ?? []
    if (ids.length === row.pages.length + 1 && row.pages.every((page) => webURL(page.url)))
      claim(itemKey(ids[0]), row)
    for (const [i, page] of row.pages.entries()) if (webURL(page.url)) claim(sourcePageKey(row, i), row)
  })
  for (const [key, row] of owners) {
    if (!row) continue
    const times = new Set([...(matched.get(row) ?? []), ...switches.get(key)!])
    matched.set(row, [...times].sort((a, b) => b - a).slice(0, 10))
  }
  return matched
}

export interface TabTarget {
  item: string
  address: string
}
export function boundPages(bindings: Binding[], spaces: ImportSpace[]) {
  const targets = new Map<number, TabTarget>()
  if (!bindings.length) return targets
  const owners = new Map<number, string>()
  const used = new Map<string, number>()
  const ambiguous = new Set<string>()
  for (const { item, tab } of bindings) {
    const owner = owners.get(tab)
    if (owner) {
      ambiguous.add(owner)
      ambiguous.add(item)
    }
    owners.set(tab, item)
    if (used.has(item)) ambiguous.add(item)
    used.set(item, tab)
  }
  const pages = new Set<string>()
  eachTab(spaces, (row) => {
    for (const [i, page] of row.pages.entries()) {
      const item = sourcePageKey(row, i)
      const tab = used.get(item)
      if (!tab || ambiguous.has(item)) continue
      if (pages.has(item)) {
        targets.delete(tab)
        continue
      }
      pages.add(item)
      const address = webURL(page.url)?.href
      if (address && address === page.url) targets.set(tab, { item, address })
    }
  })
  return targets
}
