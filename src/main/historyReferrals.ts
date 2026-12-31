import type { VisitReferral } from '../shared/historyImport'

// History rows are merged by URL, so the referring page may be written
// in a later batch. Keep a compact index of only the visits that made it
// through the same file's filters. No Chromium row IDs leave this reader.
export class HistoryReferrals {
  private positions = new Map<number, number>()
  private urls: string[] = []
  private times: number[] = []
  private previous: number[] = []
  private count = 0

  add(id: unknown, from: unknown, url: string, time: number) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) return
    const index = typeof from === 'number' ? this.positions.get(from) : undefined
    // Ambiguous millisecond ties, self references, missing pages and
    // forward references must not turn into a fabricated trail.
    const parent = index !== undefined && this.times[index] < time ? index : -1
    if (parent >= 0) this.count++
    this.positions.set(id, this.times.length)
    this.urls.push(url)
    this.times.push(time)
    this.previous.push(parent)
  }

  finish() {
    this.positions.clear()
    if (!this.count) {
      this.times = []
      this.urls = []
      this.previous = []
    }
  }

  *batches(): Generator<VisitReferral[]> {
    let batch: VisitReferral[] = []
    let chars = 0
    for (let i = 0; i < this.previous.length; i++) {
      const index = this.previous[i]
      if (index < 0) continue
      const url = this.urls[i]
      const fromURL = this.urls[index]
      batch.push({ url, time: this.times[i], fromURL, fromTime: this.times[index] })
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
