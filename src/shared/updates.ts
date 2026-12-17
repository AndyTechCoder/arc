export const desktopWorkflow = 'https://github.com/AndyTechCoder/arc/actions/workflows/desktop.yml'
export const desktopFeed =
  'https://api.github.com/repos/AndyTechCoder/arc/actions/workflows/desktop.yml/runs?branch=main&event=push&status=success&per_page=10'
export type Stamp = { commit: string; number: number }
export type UpdateState = 'checking' | 'current' | 'available' | 'failed' | 'source'
export type UpdatePanel = {
  version: string
  icon: number
  state: UpdateState
  number?: number
}

interface PublicRun {
  id?: unknown
  run_number?: unknown
  status?: unknown
  conclusion?: unknown
  head_sha?: unknown
  head_branch?: unknown
  event?: unknown
  created_at?: unknown
}
export function latestBuild(feed: unknown, local: Stamp, now = Date.now()) {
  const runs = (feed as { workflow_runs?: unknown })?.workflow_runs
  if (!Array.isArray(runs)) throw Error('No builds')
  const natural = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0
  let latest: { id: number; number: number; commit: string; created: number } | undefined
  for (const run of runs as PublicRun[]) {
    if (
      !run ||
      run.event !== 'push' ||
      run.head_branch !== 'main' ||
      run.status !== 'completed' ||
      run.conclusion !== 'success' ||
      typeof run.head_sha !== 'string' ||
      !/^[\da-f]{40}$/.test(run.head_sha) ||
      !natural(run.id) ||
      !natural(run.run_number) ||
      typeof run.created_at !== 'string'
    )
      continue
    const created = Date.parse(run.created_at)
    if (!Number.isFinite(created) || created > now + 24 * 3600_000) continue
    if (!latest || run.run_number > latest.number)
      latest = { id: run.id, number: run.run_number, commit: run.head_sha, created }
  }
  if (!latest) throw Error('No successful desktop builds')
  // Actions retains our development artifacts for 14 days. Do not
  // advertise an old run as an installable download after it expires.
  const available = now - latest.created < 14 * 24 * 3600_000
  const current = local.commit === latest.commit || (local.number > 0 && local.number >= latest.number)
  const state: UpdateState = current
    ? 'current'
    : !available
      ? 'failed'
      : local.number > 0
        ? 'available'
        : 'source'
  return {
    state,
    number: latest.number,
    url: available ? 'https://github.com/AndyTechCoder/arc/actions/runs/' + latest.id : desktopWorkflow,
  }
}
