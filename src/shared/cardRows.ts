import type { ID, Space, Workspace } from './types'
import { maximumFullList, sidebarGap, sidebarIndex, sidebarPitch, sidebarSlice } from './sidebarRows'

const rowHeight = sidebarPitch - sidebarGap
const minimumList = 22
const dividerHeight = 22 + 2 * 4

export function cardIndex(data: Workspace, space: Space, folders: Record<ID, boolean>) {
  // The Library lists the contents of open folders. It doesn't show
  // peeked pins from closed folders or add Today group headings.
  const index = sidebarIndex(
    data,
    space.pinned,
    space.today,
    { folders, collapsed: {} },
    undefined,
    'library',
  )
  const { lines, divider } = index
  const tops = new Int32Array(lines.length)
  const bottoms = new Int32Array(lines.length)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    // A folder's list immediately follows its button. Only siblings
    // have a gap, and an open empty folder still has a drop target.
    const top =
      i === divider
        ? (i ? bottoms[i - 1] : minimumList) + dividerHeight
        : i === 0
          ? 0
          : bottoms[i - 1] + (line.parent === i - 1 ? 0 : sidebarGap)
    const item = data.items[line.id]
    const empty = item.kind === 'folder' && !line.children && (folders[line.id] ?? item.open)
    tops[i] = top
    bottoms[i] = top + rowHeight + (empty ? minimumList : 0)
  }
  function at(y: number) {
    let lo = 0,
      hi = lines.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (bottoms[mid] <= y) lo = mid + 1
      else hi = mid
    }
    return lo
  }
  const large = lines.length > maximumFullList
  return {
    large,
    gapHeight: (from: number, count: number) => bottoms[from + count - 1] - tops[from],
    rows(top: number, bottom: number, focused?: ID, dragging?: ID) {
      if (!large) return sidebarSlice(index, 0, lines.length, [])
      // Tab and Shift-Tab can enter the list at either end. Keep the
      // neighbours of a focused button when the mouse wheel leaves it.
      const retain = [lines[0]?.id, lines.at(-1)?.id, dragging]
      const n = focused && index.byID.get(focused)
      if (typeof n === 'number') retain.push(lines[n - 1]?.id, focused, lines[n + 1]?.id)
      return sidebarSlice(index, at(top), at(bottom) + 1, retain)
    },
  }
}

export function cardBand(scroll: number, height: number) {
  const block = 8 * sidebarPitch
  const base = Math.floor(scroll / block) * block
  return { from: Math.max(0, base - block), end: base + 2 * block + height }
}
