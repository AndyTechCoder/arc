import { dict, list, pairs, sidebarItemId, string, unwrap, windowContext, type Dict } from './arcFormat'

// A section belongs to either a single Profile (Favorites) or a single
// Space. Empty legacy containers rely on the index. A contradictory
// tag must not become an empty legacy container when unwrapping it.
export function sectionOwner(row: Dict): Dict | undefined {
  const box = dict(row.data).itemContainer
  if (box == null) return {}
  const group = dict(unwrap(box))
  if (windowSidebar(dict(box)) || windowSidebar(group)) return
  const tag = group.containerType
  if (tag == null) return {}
  const value = unwrap(tag)
  if (value !== tag && Object.keys(dict(tag)).length !== 1) return
  const owner = dict(value)
  if (owner !== value) return
  const keys = Object.keys(owner)
  return !keys.length || (keys.length === 1 && ['spaceItems', 'topApps'].includes(keys[0]))
    ? owner
    : undefined
}

// In 2023 each regular desktop window had its own unpinned collection.
// A newer shared collection replaces them, even when it is empty. Follow
// only one generation of IDs and retain the saved order within each.
export function sectionIDs(
  space: Dict,
  zone: 'pinned' | 'unpinned',
  items: Map<string, Dict>,
  excludeWindow?: (id: string) => boolean,
) {
  for (const sections of [space.newContainerIDs, space.containerIDs, space.legacyContainerIDs]) {
    const desktop = new Set<string>()
    const forbidden = new Set<string>()
    let shared: string | undefined
    for (const [key, value] of pairs(sections)) {
      if (key !== zone && !Object.hasOwn(dict(key), zone)) continue
      const id = sidebarItemId(value)
      if (!id) continue
      if (windowContext(key) || windowSidebar(dict(key)) || windowSidebar(dict(dict(key)[zone]))) {
        forbidden.add(id)
        continue
      }
      const kind = unwrap(dict(key)[zone])
      const tag = dict(kind)
      if (Object.hasOwn(tag, 'desktop')) {
        const scope = dict(unwrap(tag.desktop))
        const raw = unwrap(scope.windowID)
        const window = string(raw) || string(dict(raw).rawValue)
        if (
          zone !== 'unpinned' ||
          !window ||
          windowSidebar(scope) ||
          excludeWindow?.(window) ||
          Object.keys(tag).length !== 1
        )
          forbidden.add(id)
        else desktop.add(id)
      } else if (
        kind == null ||
        kind === true ||
        kind === 'shared' ||
        (!Object.keys(tag).length && typeof kind === 'object') ||
        (Object.keys(tag).length === 1 && Object.hasOwn(tag, 'shared'))
      ) {
        shared ??= id
      } else forbidden.add(id)
    }
    if (!shared && !desktop.size && !forbidden.size) continue
    return (shared ? [shared] : [...desktop]).filter((id) => {
      const row = items.get(id)
      if (!row || forbidden.has(id) || windowSidebar(row)) return false
      const owner = sectionOwner(row)
      if (!owner || Object.hasOwn(owner, 'topApps')) return false
      if (!Object.hasOwn(owner, 'spaceItems')) return true
      const parent = sidebarItemId(owner.spaceItems)
      return !!parent && parent.toLowerCase() === string(space.id).toLowerCase()
    })
  }
  return []
}

export function windowSidebar(row: Dict) {
  return (
    row.isPrivate === true ||
    row.isIncognito === true ||
    windowContext(row.sidebarContext) ||
    windowContext(row.containerType)
  )
}

// Arc has written rows as arrays of records, as dictionaries, and as
// pairs with wrapped Swift identifiers. If the key and the row both
// name an ID they have to agree.
export function sidebarRecords(raw: unknown) {
  const result: Dict[] = []
  function insert(value: unknown, key?: string) {
    const row = dict(value)
    const id = Object.hasOwn(row, 'id') ? sidebarItemId(row.id) : key
    if (!id || (key !== undefined && key !== id) || !Object.keys(row).length) return
    result.push(row.id === id ? row : { ...row, id })
  }
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const row = raw[i]
      if (
        typeof row === 'string' ||
        (!Object.hasOwn(dict(row), 'id') &&
          (Object.hasOwn(dict(row), '_0') || Object.hasOwn(dict(row), 'rawValue')))
      )
        insert(raw[++i], sidebarItemId(row))
      else insert(row)
    }
  } else for (const [key, row] of Object.entries(dict(raw))) insert(row, sidebarItemId(key))
  return result
}

// A later record cannot replace a different item with the same ID,
// even when one of the two is private.
export function regularItems(raw: unknown) {
  const items = new Map<string, Dict>()
  const parents = new Map<string, string>()
  const blocked = new Set<string>()
  for (const row of sidebarRecords(raw)) {
    const id = string(row.id)
    for (const child of list(row.childrenIds ?? row.childrenIDs)) {
      const key = sidebarItemId(child)
      if (!key || key === id) continue
      const parent = parents.get(key)
      parents.set(key, parent === undefined || parent === id ? id : '')
    }
    const data = dict(row.data)
    if (
      items.has(id) ||
      windowSidebar(row) ||
      windowSidebar(data) ||
      Object.values(data).some((v) => windowSidebar(dict(v)) || windowSidebar(dict(unwrap(v))))
    ) {
      blocked.add(id)
    } else items.set(id, row)
  }
  for (const id of blocked) items.delete(id)
  function childOf(id: string, parent: string) {
    const row = items.get(id)
    if (!row || parent === id) return
    if (dict(row.data).itemContainer) {
      const owner = sectionOwner(row)
      if (!owner || Object.keys(owner).length) return
    }
    // A stale entry can survive in the old folder after a move. Prefer
    // the child's recorded parent. Without one, require a unique claim.
    const expected = row.parentID == null ? parents.get(id) : sidebarItemId(row.parentID)
    if (expected !== parent) return
    return row
  }
  function root(id: string) {
    const row = items.get(id)
    return row && row.parentID == null && !parents.has(id) ? row : undefined
  }
  return { items, childOf, root }
}
