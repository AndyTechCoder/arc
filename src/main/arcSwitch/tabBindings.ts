import { dict, list, type Dict } from '../../shared/arcFormat'
import type { ImportItem, ImportSpace } from '../../shared/transfer'
import { sourcePageId } from '../../shared/importOpeners'
import { webURL } from '../../shared/urls'
import { itemKey, type ArcWindow } from './layout'
import { normalBrowserContext, savedDirectory } from '../../shared/arcProfile'
import { windowProfile, savedIdentifier, type WindowPage } from './windowSidebars'

// Arc maps a sidebar item inside a specific window and Profile to
// a local Chromium tab number. This file contains references, not the
// addresses. Never use a number on its own or fall back to another Profile.
type Binding = { window: string; item: string; tab: number; temporary?: boolean }
export function readBindings(
  source: Dict,
  windows: ArcWindow[],
  temporary?: ReadonlyMap<string, WindowPage[]>,
) {
  const profiles = new Map<string, Binding[]>()
  const records = list(dict(source.mapping).keysToValues)
  if (records.length % 2 || records.length > 200_000) return profiles
  const regular = new Set(windows.map((w) => w.id).filter(Boolean))
  const panels = new Map<string, Map<string, { directory: string; machine: string }>>()
  for (const [directory, pages] of temporary ?? [])
    for (const page of pages) {
      const window = panels.get(page.window) ?? new Map()
      window.set(page.item, { directory, machine: page.machine })
      panels.set(page.window, window)
    }
  if (!regular.size && !panels.size) return profiles
  for (let i = 0; i < records.length; i += 2) {
    const key = dict(records[i])
    const browser = dict(key.browser)
    const window = savedIdentifier(browser.windowID)
    const panel = panels.get(window)
    const context = dict(browser.contextID)
    const item = savedIdentifier(key.itemId)
    const tab = records[i + 1]
    if (
      Object.keys(key).some((k) => k !== 'browser' && k !== 'itemId') ||
      Object.keys(browser).some((k) => k !== 'windowID' && k !== 'contextID') ||
      (!panel && !regular.has(window)) ||
      !item ||
      item.length > 256 ||
      typeof tab !== 'number' ||
      !Number.isSafeInteger(tab) ||
      tab <= 0 ||
      tab > 0x7fffffff
    )
      continue
    if (
      Object.entries(context).some(([key, value]) => {
        if (key === 'profile') return false
        if (key === 'contextType') return !normalBrowserContext(value)
        return (key !== 'isIncognito' && key !== 'isPrivate') || value !== false
      })
    )
      continue
    const raw = context.profile
    const target = panel?.get(item)
    const owner = panel && windowProfile(raw)
    if (
      panel &&
      (!owner || !target || target.directory !== owner.name || target.machine !== owner.machine)
    )
      continue
    const directory = owner?.name ?? savedDirectory(raw)
    if (!directory) continue
    const group = profiles.get(directory) ?? []
    group.push({ window, item, tab, ...(panel && { temporary: true }) })
    profiles.set(directory, group)
  }
  return profiles
}

type SourceTab = Extract<ImportItem, { type: 'tab' }>
export function sourcePageKey(tab: SourceTab, index: number) {
  const key = sourcePageId(tab, index)
  return key ? itemKey(key) : ''
}

function eachTab(spaces: ImportSpace[], accept: (tab: SourceTab, location?: string) => void) {
  function visit(items: ImportItem[], location?: string) {
    for (const row of items) {
      if (row.type === 'group')
        visit(row.children, location && !row.live ? location + ' › ' + row.name : undefined)
      else accept(row, row.liveItemId || row.livePull ? undefined : location)
    }
  }
  visit(spaces[0]?.favorites ?? [], 'Favorites')
  for (const space of spaces) {
    visit(space.pinned, space.name || 'Pinned tabs')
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
  pin?: { name: string; location: string }
}
export function boundPages(bindings: Binding[], spaces: ImportSpace[], temporary: WindowPage[] = []) {
  const targets = new Map<number, TabTarget>()
  if (!bindings.length) return targets
  const owners = new Map<number, string>()
  const used = new Map<string, Binding>()
  const ambiguous = new Set<string>()
  for (const binding of bindings) {
    const { item, tab } = binding
    const owner = owners.get(tab)
    if (owner) {
      ambiguous.add(owner)
      ambiguous.add(item)
    }
    owners.set(tab, item)
    if (used.has(item)) ambiguous.add(item)
    used.set(item, binding)
  }
  const pages = new Set<string>()
  function attach(item: string, url: string, window?: string, pin?: TabTarget['pin']) {
    const binding = used.get(item)
    if (!binding || ambiguous.has(item)) return
    if (pages.has(item)) {
      targets.delete(binding.tab)
      return
    }
    pages.add(item)
    // An ID appearing in two scopes is ambiguous. A temporary page
    // also needs an exact match to the window that owns its container.
    if (binding.temporary ? binding.window !== window : window !== undefined) return
    const address = webURL(url)?.href
    if (address && address === url) targets.set(binding.tab, { item, address, pin })
  }
  eachTab(spaces, (row, location) => {
    for (const [i, page] of row.pages.entries()) {
      const pin =
        location && !page.document
          ? {
              name: (page.pane?.name || row.name || page.title || page.url).slice(0, 256),
              location:
                location.slice(0, 512) +
                (row.pages.length > 1 ? ' · Pane ' + (i + 1) + ' of ' + row.pages.length : ''),
            }
          : undefined
      attach(sourcePageKey(row, i), page.url, undefined, pin)
    }
  })
  for (const page of temporary) attach(page.item, page.url, page.window)
  return targets
}
