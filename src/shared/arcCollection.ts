import { sectionIDs, windowSidebar } from './arcContainers'
import {
  dict,
  iconFor,
  list,
  readArcTheme,
  records,
  savedTab,
  splitLayout,
  string,
  unwrap,
  type Dict,
} from './arcFormat'
import { collectionIcon, safeTitle, type Collection } from './sharing'
import type { ImportItem } from './transfer'
import { displayURL, webURL } from './urls'
import { MAX_PANES, paneLabel } from './workspace'

// A split has its own title, and Arc's child records have independent
// labels. Never replace the saved page title with a sidebar rename.
export function splitPages(tabs: ImportItem[]) {
  return tabs.flatMap((item) => {
    if (item.type !== 'tab') return []
    if (item.pages.length !== 1 || (!item.name && !item.icon && !item.referrer)) return item.pages
    const pane = paneLabel(item)
    return [
      { ...item.pages[0], ...(pane && { pane }), ...(item.referrer && { referrer: item.referrer }) },
    ]
  })
}

function identifier(raw: unknown) {
  const value = unwrap(raw)
  return string(value) || string(dict(value).rawValue)
}

// A private marker on either side of Swift's associated-value wrapper
// belongs to the whole value. Never strip it during normalization.
function publicRecord(raw: unknown) {
  const value = dict(unwrap(raw))
  return windowSidebar(dict(raw)) || windowSidebar(value) ? undefined : value
}

// In a SidebarSharedObject, item IDs belong to the embedded snapshot,
// even when they collide with real tabs in this or another Profile.
// Walk only its declared roots. Never look up an author, share ID,
// local file, preview, account, live source or original Profile.
export function arcCollection(
  raw: unknown,
  label: string,
  skip: () => void,
  reserve?: () => void,
): Collection | undefined {
  const share = publicRecord(raw)
  if (!share) return
  const data = publicRecord(share.sidebarData)
  if (!data) return
  const [kind, ...other] = Object.keys(data)
  if (other.length || !['space', 'tab', 'tabs'].includes(kind)) return
  const source = publicRecord(data[kind])
  if (!source) return
  const rows = new Map<string, Dict>()
  const duplicates = new Set<string>()
  for (const entry of records(source.items)) {
    const id = string(entry.id)
    if (!id || id.length > 256) continue
    if (rows.has(id)) duplicates.add(id)
    rows.set(id, entry)
  }
  for (const id of duplicates) rows.delete(id)
  const visited = new Set<string>()
  function reject(): ImportItem[] {
    skip()
    return []
  }
  function visit(key: string, depth: number, parent?: string): ImportItem[] {
    const row = rows.get(key)
    if (!row || depth > 32 || visited.has(key) || windowSidebar(row)) return reject()
    const owner = identifier(row.parentID)
    if (row.parentID != null && !owner) return reject()
    if (owner && (parent ? owner !== parent : rows.has(owner) || duplicates.has(owner))) return reject()
    visited.add(key)
    const payload = dict(row.data)
    if (Object.keys(payload).length !== 1) return reject()
    const detail = publicRecord(payload.tab ?? payload.list ?? payload.splitView ?? payload.tabGroup)
    if (!detail) return reject()
    const name = safeTitle(row.title) || undefined
    const icon = collectionIcon(iconFor(row) || iconFor(detail))
    if (payload.tab) {
      const saved = savedTab(detail)
      const address = string(saved.url).trim()
      const url =
        address.length <= 32768 && !/[\p{Cc}\p{Bidi_Control}]/u.test(address) && webURL(address)
      if (!url) return reject()
      reserve?.()
      return [
        {
          type: 'tab',
          name,
          icon,
          pages: [
            {
              url: url.href,
              title: safeTitle(saved.title) || name || displayURL(url.href),
            },
          ],
        },
      ]
    }
    const ids = list(row.childrenIds ?? row.childrenIDs).map(identifier)
    if (payload.list || payload.tabGroup) {
      const children = ids.flatMap((id) => visit(id, depth + 1, key))
      return children.length
        ? [{ type: 'group', name: name || safeTitle(detail.title) || 'Folder', icon, children }]
        : []
    }
    if (!payload.splitView) return reject()
    const paneIds: string[] = []
    const tabs = ids.flatMap((id) => {
      const items = visit(id, depth + 1, key)
      if (items.length === 1 && items[0].type === 'tab' && items[0].pages.length === 1) paneIds.push(id)
      return items
    })
    if (tabs.length > MAX_PANES || paneIds.length !== tabs.length || !tabs.length) return tabs
    const pages = splitPages(tabs)
    return [{ type: 'tab', name, icon, pages, ...splitLayout(detail, paneIds) }]
  }
  if (kind === 'space') {
    const space = publicRecord(source.space)
    if (!space) return
    const section = (zone: 'pinned' | 'unpinned') =>
      sectionIDs(space, zone, rows, () => true).flatMap((id) => {
        const root = rows.get(id)!
        return list(root.childrenIds ?? root.childrenIDs).flatMap((child) =>
          visit(identifier(child), 0, id),
        )
      })
    // Only shared sections belong in a published Space, never the
    // original owner's private desktop containers or Favorites.
    const pinned = section('pinned')
    const items = [...pinned, ...section('unpinned')]
    if (!items.length) return
    return {
      kind: 'Space',
      name: safeTitle(space.title ?? space.name) || safeTitle(label) || 'Space',
      items,
      pinnedCount: pinned.length,
      theme: readArcTheme(dict(unwrap(space.customInfo)).windowTheme),
      icon: collectionIcon(iconFor(space)),
    }
  }
  const roots = kind === 'tab' ? [source.rootID] : list(source.rootItems)
  const items = roots.flatMap((root) => visit(identifier(root), 0))
  if (!items.length) return
  const first = items[0]
  const slug = unwrap(share.slug)
  const group = items.length === 1 && first.type === 'group'
  const split = items.length === 1 && first.type === 'tab' && first.pages.length > 1
  const folder = group || slug === 'folder' || Object.hasOwn(dict(slug), 'folder')
  const type = folder ? 'Folder' : split ? 'Split View' : 'Tabs'
  const name = safeTitle(label) || (items.length === 1 && first.name) || type
  return {
    kind: type,
    name,
    items: folder && !group ? [{ type: 'group', name, children: items }] : items,
  }
}
