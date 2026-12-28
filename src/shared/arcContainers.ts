import { dict, pairs, string, unwrap, windowContext, type Dict } from './arcFormat'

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
      const id = string(unwrap(value))
      if (!id) continue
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
      const group = dict(unwrap(dict(row.data).itemContainer))
      const owner = dict(group.containerType)
      if (windowSidebar(group) || Object.hasOwn(owner, 'topApps')) return false
      if (!Object.hasOwn(owner, 'spaceItems')) return true
      const raw = unwrap(owner.spaceItems)
      const parent = string(raw) || string(dict(raw).rawValue)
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
