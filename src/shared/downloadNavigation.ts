import { applyPatches, type Patch } from 'immer'
import type { ID, Space } from './types'

interface Change {
  label: string
  undo: Patch[]
  redo: Patch[]
}

// A URL can turn into an attachment *after* more tabs were opened.
// Keep later edits undoable without replaying array positions from a
// sidebar that still contained the temporary tab. Only walk Space
// changes, leaving page state, settings and the Archive untouched.
export function retireNavigation<T extends Change>(
  history: T[],
  current: Space[],
  id: ID,
  previous: ID | null,
  direction: 'undo' | 'redo',
) {
  function without(space: Space): Space {
    if (!space.today.includes(id) && space.activeId !== id) return space
    return {
      ...space,
      today: space.today.filter((v) => v !== id),
      activeId: space.activeId === id ? previous : space.activeId,
    }
  }
  function project(patches: Patch[], target: Space[]) {
    const changed = new Set<number>()
    const result: Patch[] = []
    for (const patch of patches) {
      const [root, index, key] = patch.path
      if (root === 'items' && index === id) continue
      if (root !== 'spaces' || (patch.op === 'remove' && !key)) result.push(patch)
      else if (index === undefined) result.push({ ...patch, value: target.map(without) })
      else if (typeof index === 'number' && key === undefined)
        result.push({ ...patch, value: without(patch.value) })
      else if (typeof index === 'number' && key === 'today') {
        if (changed.has(index)) continue
        changed.add(index)
        result.push({
          op: 'replace',
          path: ['spaces', index, 'today'],
          value: without(target[index]).today,
        })
      } else if (key === 'activeId' && patch.value === id) result.push({ ...patch, value: previous })
      else result.push(patch)
    }
    return result
  }

  let spaces = current
  for (let i = history.length - 1; i >= 0; i--) {
    const change = history[i]
    if (
      direction === 'undo' &&
      change.label === 'New Tab' &&
      change.undo.some(
        ({ op, path }) => op === 'remove' && path[0] === 'items' && path[1] === id && path.length === 2,
      )
    ) {
      history.splice(i, 1)
      break
    }
    const edits = change[direction].filter((p) => p.path[0] === 'spaces')
    if (!edits.length) continue
    const next = applyPatches(
      spaces,
      edits.map((p) => ({ ...p, path: p.path.slice(1) })),
    )
    history[i] = {
      ...change,
      undo: project(change.undo, direction === 'undo' ? next : spaces),
      redo: project(change.redo, direction === 'redo' ? next : spaces),
    }
    spaces = next
  }
}
