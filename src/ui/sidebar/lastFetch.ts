export function lastFetch(updated?: number, failed = false, source?: 'pulls') {
  if (failed) return 'Failed to update'
  if (!updated) return 'No updates yet'
  const minutes = Math.max(0, Math.floor((Date.now() - updated) / 60_000))
  const elapsed = !minutes ? 'just now' : minutes === 1 ? '1 minute ago' : minutes + ' minutes ago'
  if (source === 'pulls') return 'Last fetched ' + elapsed
  return 'Last fetch: ' + (!minutes ? 'Just now' : elapsed)
}
