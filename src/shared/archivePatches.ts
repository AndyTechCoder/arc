import { applyPatches, current, isDraft, produce, type Patch } from 'immer'
import type { ArchiveEntry, Workspace } from './types'

// A read-only view for searches and filtering inside a transaction. Reading
// every row through an Immer proxy makes every old tab part of the edit.
export function readArchive({ archive }: Workspace): readonly ArchiveEntry[] {
  return isDraft(archive) ? current(archive) : archive
}

// Keep the on-disk order newest first. Copy the array once per transaction
// and retain each existing row by reference. Never mutate a retained row.
export function editArchive(data: Workspace) {
  if (isDraft(data.archive)) data.archive = readArchive(data).slice()
  return data.archive
}

// Array.unshift on a draft would replace every shifted row, including its
// page data and icons, over synchronous IPC. Represent just the insertions
// and removals as ordinary Immer patches. Other data stays in its own paths.
export function archivePatches(before: Workspace, after: Workspace, patches: Patch[]): Patch[] {
  const a = before.archive
  const b = after.archive
  if (a === b) return patches
  const index = patches.findIndex(
    (p) => p.op === 'replace' && p.path.length === 1 && p.path[0] === 'archive',
  )
  if (index < 0) return patches
  const previous = new Set(a)
  const removed: Patch[] = []
  const added: Patch[] = []
  let i = 0
  function remove() {
    // Undo can run after another, automatic archive. Remember the exact
    // entry being removed in case it has moved down the list.
    removed.push({ op: 'remove', path: ['archive', i], value: a[i].id })
    i++
  }
  for (const [j, entry] of b.entries()) {
    if (!previous.has(entry)) added.push({ op: 'add', path: ['archive', j], value: entry })
    else {
      while (i < a.length && a[i] !== entry) remove()
      if (i === a.length) return patches // Reorder or full replacement.
      i++
    }
  }
  while (i < a.length) remove()
  // Bulk resets do not benefit from a separate patch for every entry.
  if (removed.length === a.length && a.length + b.length > 256) return patches
  return [...patches.slice(0, index), ...removed.reverse(), ...added, ...patches.slice(index + 1)]
}

export function applyWorkspacePatches(data: Workspace, patches: Patch[]) {
  // Whole-workspace and nested edits keep Immer's normal semantics.
  const rows = patches.filter((p) => p.path[0] === 'archive')
  if (
    !rows.length ||
    rows.some((p) => p.path.length !== 2 || p.op === 'replace') ||
    patches.some((p) => !p.path.length)
  )
    return applyPatches(data, patches)
  const rest = patches.filter((p) => p.path[0] !== 'archive')
  function apply(draft: Workspace) {
    if (rest.length) applyPatches(draft, rest)
    const entries = editArchive(draft)
    for (const { path, op, value } of rows) {
      let index = path[1]
      if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0)
        throw Error('Invalid archive position')
      if (op === 'remove' && typeof value === 'string' && entries[index]?.id !== value) {
        index = entries.findIndex((entry) => entry.id === value)
        if (index === -1) continue
      }
      if (index > entries.length || (op === 'remove' && index === entries.length))
        throw Error('Invalid archive position')
      if (op === 'remove') entries.splice(index, 1)
      else entries.splice(index, 0, value)
    }
  }
  // In a renderer's undo transaction preserve the draft so the resulting
  // patches still address just the edited paths, never the whole workspace.
  if (!isDraft(data)) return produce(data, apply)
  apply(data)
  return data
}
