import { sitePosition } from './siteRanks'
import type { HistoryEntry } from './types'

// Compare the available Arc importance and recency signals across the
// current candidates. The literal search has no visit or typed count
// and uses the observed 60-day default for a missing navigation time.
export function historyPriorities(
  entries: HistoryEntry[],
  now = Date.now(),
  mostVisited?: ReadonlyMap<string, number>,
) {
  const rows = entries.map((row) => ({ row, priority: 0, bonus: Math.min(7, row.visits) }))
  if (rows.length < 2) return rows
  function include(values: number[], missing: number, weight: number) {
    values.push(missing)
    const mean = values.reduce((a, b) => a + b, 0) / values.length
    const deviation = Math.sqrt(
      values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length,
    )
    if (!deviation) return
    for (const [i, entry] of rows.entries()) entry.priority += (weight * (values[i] - mean)) / deviation
  }
  include(
    entries.map((r) => r.visits),
    0,
    (10 * 3) / 13,
  )
  include(
    entries.map((r) => r.typedCount ?? 0),
    0,
    (10 * 4) / 13,
  )
  // Rank belongs to the actual destination in this Profile's list.
  // Never transfer it to a different address on the same host.
  if (mostVisited?.size)
    include(
      entries.map((r) => mostVisited.get(r.url) ?? 20),
      20,
      -(10 * 2) / 13,
    )
  if (entries.some((r) => r.siteEngagement))
    include(
      entries.map((r) => r.siteEngagement ?? 0),
      0,
      (10 * 2) / 13,
    )
  // Global popularity has half the weight of personal site engagement.
  // Leave the user's typed count and most visited rank independent.
  const unlisted = 505
  const positions = entries.map((r) => sitePosition(r.url) ?? unlisted)
  if (positions.some((n) => n !== unlisted)) include(positions, unlisted, -10 / 13)
  include(
    entries.map((r) => (r.lastVisit - now) / 1000),
    -60 * 86400,
    15,
  )

  // Keep the existing range relative to other providers. Stable order
  // breaks ties when every result has the same number of visits.
  const bonuses = rows.map((r) => r.bonus)
  const low = Math.min(...bonuses)
  const high = Math.max(...bonuses)
  rows.sort((a, b) => b.priority - a.priority)
  const floor = rows.at(-1)!.priority
  const spread = rows[0].priority - floor
  if (spread) for (const r of rows) r.bonus = low + ((high - low) * (r.priority - floor)) / spread
  return rows
}
