import type { VisitReferral } from '../shared/historyImport'

// Each URL has one chain in encounter order. The source query also
// visits Chromium IDs in order, even when timestamps are out of order.
// Keep one timestamp and one set of flags per visit for both views.
export interface PageVisits {
  url: string
  title: string
  first: number
  last: number
  unordered?: boolean
  index?: Set<number>
}

// Position zero is the end of a chain. Chunks let a small Profile start
// small and a large one grow without copying the entire preview.
const size = 4096
const mask = size - 1
class Chunk {
  times = new Float64Array(size)
  flags = new Uint16Array(size)
  next = new Uint32Array(size)
  parent?: Uint32Array
  ids?: Float64Array
  urls?: string[]
}
const chunk = (position: number) => Math.floor(position / size)

export class HistoryTimeline {
  private chunks: Chunk[] = []
  private links = 0
  private count = 0

  get referralCount() {
    return this.links
  }

  private time(position: number) {
    return this.chunks[chunk(position)].times[position & mask]
  }

  private next(position: number) {
    return this.chunks[chunk(position)].next[position & mask]
  }

  includes(page: PageVisits, time: number) {
    if (!page.first) return false
    if (page.index) return page.index.has(time)
    const last = this.time(page.last)
    if (time === last) return true
    if (!page.unordered && time > last) return false
    // Most pages have a single visit. Only index a long chain when a
    // lookup actually needs to walk it, including out-of-order imports.
    let cursor = page.first
    for (let i = 0; cursor && i < 16; i++, cursor = this.next(cursor)) {
      if (this.time(cursor) === time) return true
    }
    if (!cursor) return false
    const index = new Set<number>()
    for (let i = page.first; i; i = this.next(i)) index.add(this.time(i))
    page.index = index
    return index.has(time)
  }

  // The importer orders INTEGER PRIMARY KEY rows by ID. There may be
  // gaps, filtered visits and IDs too large to represent safely. Resolve
  // only an exact earlier ID, usually the immediately preceding row.
  private find(id: number) {
    let low = 1
    let high = this.count
    while (low <= high) {
      const i = high === this.count ? high : Math.floor((low + high) / 2)
      const value = this.chunks[chunk(i)].ids?.[i & mask] ?? 0
      if (value === id) return i
      if (value < id) low = i + 1
      else high = i - 1
    }
    return 0
  }

  add(page: PageVisits, time: number, flags: number, id: unknown, from: unknown) {
    if (this.includes(page, time)) return false
    const position = this.count + 1
    const block = (this.chunks[chunk(position)] ??= new Chunk())
    const slot = position & mask
    block.times[slot] = time
    block.flags[slot] = flags
    if (page.last) {
      this.chunks[chunk(page.last)].next[page.last & mask] = position
      if (time < this.time(page.last)) page.unordered = true
    } else page.first = position
    page.last = position
    page.index?.add(time)
    if (typeof id === 'number' && id > 0 && Number.isSafeInteger(id)) {
      block.ids ??= new Float64Array(size)
      block.urls ??= []
      block.ids[slot] = id
      block.urls[slot] = page.url
      if (typeof from === 'number' && from > 0 && from < id) {
        const previous = this.find(from)
        if (previous && this.time(previous) < time) {
          this.links++
          block.parent ??= new Uint32Array(size)
          block.parent[slot] = previous
        }
      }
    }
    this.count = position
    return true
  }

  finish() {
    // Drop Chromium identifiers before exposing the preview. Only local
    // positions are needed when reconnecting visits after the merge.
    for (const block of this.chunks) {
      block.ids = undefined
      if (!this.links) block.urls = undefined
    }
  }

  *visits(page: PageVisits) {
    for (let i = page.first; i; i = this.next(i)) {
      const block = this.chunks[chunk(i)]
      yield { time: block.times[i & mask], flags: block.flags[i & mask] }
    }
  }

  *referrals(): Generator<VisitReferral[]> {
    if (!this.links) return
    let batch: VisitReferral[] = []
    let chars = 0
    for (let i = 1; i <= this.count; i++) {
      const block = this.chunks[chunk(i)]
      const previous = block.parent?.[i & mask]
      if (!previous) continue
      const url = block.urls![i & mask]
      const fromURL = this.chunks[chunk(previous)].urls![previous & mask]
      batch.push({ url, time: this.time(i), fromURL, fromTime: this.time(previous) })
      chars += url.length + fromURL.length
      if (batch.length >= 192 || chars >= 128 * 1024) {
        yield batch
        chars = 0
        batch = []
      }
    }
    if (batch.length) yield batch
  }
}
