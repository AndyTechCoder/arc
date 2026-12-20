import type { ArchiveEntry, Workspace } from '../shared/types'

type Block = { rows: ArchiveEntry[]; bytes: Buffer }

// The archive shares immutable rows between revisions. Cache at most one
// revision's blocks. Closing a tab can then reuse the older part of the file
// even though every array index has moved by one.
export class SidebarChunks {
  private cache = new Map<ArchiveEntry, Block>()

  clear() {
    this.cache.clear()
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

  // A single ordinary Sidebar.json, preserving key order and Unicode.
  *encode(data: Workspace) {
    let text = '{'
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue
      if (text !== '{') text += ','
      text += JSON.stringify(key) + ':'
      if (key === 'archive') {
        yield text + '['
        yield* this.archive(data.archive)
        text = ']'
      } else text += JSON.stringify(value)
    }
    yield text + '}'
  }
}
