export function lastFetch(updated?: number, failed = false) {
  if (failed) return 'Failed to update'
  if (!updated) return 'No updates yet'
  const minutes = Math.max(0, Math.floor((Date.now() - updated) / 60_000))
  return (
    'Last fetch: ' + (!minutes ? 'Just now' : minutes === 1 ? '1 minute ago' : minutes + ' minutes ago')
  )
}
