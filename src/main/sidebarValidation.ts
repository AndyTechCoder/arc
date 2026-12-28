import type { Patch } from 'immer'
import type { Workspace } from '../shared/types'
import { validateTabTimes } from '../shared/tabTimes'
import { tabInSpace, validateTab, validateWorkspace } from '../shared/workspace'

// Only these edits can reuse a previous structural check. The patch paths
// identify candidates. Check identity and the resulting rows themselves,
// never the values supplied in the patch. A new, removed or moved page, an
// edit to a folder, a Profile change or an unknown path takes the full walk.
function localEdit(before: Workspace, next: Workspace, changes: readonly Patch[]) {
  const tabs = new Set<string>()
  const selections = new Set<number>()
  for (const { path } of changes) {
    const [root, key, field] = path
    switch (root) {
      case 'tabTimes':
        if (path.length > 2) return false
        break
      case 'items':
        if (typeof key !== 'string' || path.length < 3) return false
        tabs.add(key)
        break
      case 'spaces':
        if (typeof key !== 'number' || path.length !== 3 || field !== 'activeId') return false
        selections.add(key)
        break
      case 'lastSpaceId':
        if (path.length !== 1 || !next.spaces.some((space) => space.id === next.lastSpaceId))
          return false
        break
      case 'docs':
      case 'settings':
      case 'boosts':
      case 'media':
        if (path.length < 2) return false
        break
      default:
        return false
    }
  }
  if (before.tabTimes !== next.tabTimes) validateTabTimes(next)
  for (const id of tabs) {
    const old = before.items[id]
    const tab = next.items[id]
    if (
      old?.kind !== 'tab' ||
      tab?.kind !== 'tab' ||
      tab.id !== old.id ||
      tab.pages.length !== old.pages.length ||
      !old.pages.every((page, i) => page.id === tab.pages[i]?.id)
    )
      return false
    validateTab(tab)
  }
  for (const index of selections) {
    const space = next.spaces[index]
    if (!space || (space.activeId && !tabInSpace(next, space, space.activeId)))
      throw Error('Invalid selection')
  }
  return true
}

export class SidebarValidation {
  private verified = new WeakSet<Workspace>()

  check(data: Workspace, before?: Workspace, changes?: readonly Patch[]) {
    if (this.verified.has(data)) return
    if (!before || !changes || !this.verified.has(before) || !localEdit(before, data, changes))
      validateWorkspace(data)
    // Only immutable revisions produced by the store can be reused. Newly
    // parsed, imported or restored trees always start with a complete check.
    if (Object.isFrozen(data)) this.verified.add(data)
  }
}
