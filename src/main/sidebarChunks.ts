import { savedVisits } from '../shared/tabTimes'
import type { ArchiveEntry, SidebarItem, Workspace } from '../shared/types'

type Block = { rows: ArchiveEntry[]; bytes: Buffer }
type ItemBlock = { keys: string[]; rows: SidebarItem[]; bytes: Buffer }

// The archive shares immutable rows between revisions. Cache at most one
// revision's blocks. Closing a tab can then reuse the older part of the file
// even though every array index has moved by one.
export class SidebarChunks {
  private cache = new Map<ArchiveEntry, Block>()
  private items = new Map<SidebarItem, ItemBlock>()

  clear() {
    this.cache.clear()
    this.items.clear()
  }

  private *archive(items: ArchiveEntry[]) {
    const next = new Map<ArchiveEntry, Block>()
    let budget = 24 * 1024 * 1024
    for (let i = 0; i < items.length;) {
      const first = items[i]
      let block = this.cache.get(first)
      if (!block || !block.rows.every((row, j) => row === items[i + j])) {
        // End at the next reusable block. Coalesce small runs of new tabs
        // so repeated closes don't degenerate into one disk write per row.
        let end = i + 1
        while (
          end < items.length &&
          end - i < 128 &&
          (this.cache.get(items[end])?.rows.length ?? 0) < 32
        )
          end++
        const rows = items.slice(i, end)
        const bytes = Buffer.from(',' + JSON.stringify(rows).slice(1, -1))
        block = { rows, bytes }
      }
      if (block.bytes.length <= budget && block.rows.every(Object.isFrozen)) {
        next.set(first, block)
        budget -= block.bytes.length
      }
      yield i ? block.bytes : block.bytes.subarray(1)
      i += block.rows.length
    }
    this.cache = next
  }

  // Many imported workspaces are dominated by pins in nested folders
  // rather than the archive. Keep the original object's key order even
  // across insertions and deletes. A block can move only as a whole.
  private *sidebar(data: Workspace) {
    const items = data.items
    const visits = savedVisits(data)
    const at = (key: string) => visits?.get(key) ?? items[key]
    const next = new Map<SidebarItem, ItemBlock>()
    const ids = Object.keys(items)
    let budget = 16 * 1024 * 1024
    for (let i = 0; i < ids.length;) {
      const first = at(ids[i])
      let block = this.items.get(first)
      if (!block || !block.keys.every((key, j) => key === ids[i + j] && at(key) === block!.rows[j])) {
        let end = i + 1
        while (
          end < ids.length &&
          end - i < 128 &&
          (this.items.get(at(ids[end]))?.rows.length ?? 0) < 32
        )
          end++
        const keys = ids.slice(i, end)
        const rows = keys.map(at)
        const part = Object.fromEntries(keys.map((key, j) => [key, rows[j]]))
        const bytes = Buffer.from(',' + JSON.stringify(part).slice(1, -1))
        block = { keys, rows, bytes }
      }
      if (block.bytes.length <= budget && block.rows.every(Object.isFrozen)) {
        next.set(first, block)
        budget -= block.bytes.length
      }
      yield i ? block.bytes : block.bytes.subarray(1)
      i += block.rows.length
    }
    this.items = next
  }

  // A single ordinary Sidebar.json, preserving key order and Unicode.
  *encode(data: Workspace) {
    let text = '{'
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined || key === 'tabTimes') continue
      if (text !== '{') text += ','
      text += JSON.stringify(key) + ':'
      if (key === 'archive') {
        yield text + '['
        yield* this.archive(data.archive)
        text = ']'
      } else if (key === 'archiveFolders' && data.archiveFolders) {
        yield text + '['
        for (let i = 0; i < data.archiveFolders.length; i += 256) {
          const block = data.archiveFolders.slice(i, i + 256)
          yield (i ? ',' : '') + JSON.stringify(block).slice(1, -1)
        }
        text = ']'
      } else if (key === 'items') {
        yield text + '{'
        yield* this.sidebar(data)
        text = '}'
      } else text += JSON.stringify(value)
    }
    yield text + '}'
  }
}
