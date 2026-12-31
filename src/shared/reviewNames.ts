// A name is only a display hint. Preserve source order and use the original
// IDs for every choice, even when a visible label needs disambiguation.
export function reviewNames<T extends { name: string }>(
  entries: readonly T[],
  detail?: (entry: T) => string,
) {
  const key = (name: string) => name.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase()
  const keys = entries.map((entry) => key(entry.name))
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const name of keys) {
    if (seen.has(name)) repeated.add(name)
    seen.add(name)
  }
  const numbered = (entry: T, i: number) => entry.name + ' (' + (i + 1) + ')'
  const result = entries.map((entry, i) => ({
    entry,
    label: !repeated.has(keys[i])
      ? entry.name
      : detail
        ? entry.name + ' · ' + detail(entry)
        : numbered(entry, i),
  }))
  // A real Space could itself be named “Notes (1)”. In that case put
  // a distinct position on every row rather than creating a new collision.
  if (repeated.size && new Set(result.map(({ label }) => key(label))).size < result.length)
    result.forEach((row, i) => {
      row.label = numbered(row.entry, i)
    })
  return result
}
