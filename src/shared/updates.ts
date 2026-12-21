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
export interface PublicBuild extends Stamp {
  id: number
  created: number
}

export const day = 86400_000
// Retention is counted from the start of the run so it never promises
// availability after the matching desktop artifact has expired.
export const retention =
  (typeof process !== 'undefined' && process.platform === 'darwin' ? 30 : 14) * day

export function selectBuild(feed: unknown, now = Date.now()): PublicBuild {
  const runs = (feed as { workflow_runs?: unknown })?.workflow_runs
  if (!Array.isArray(runs)) throw Error('No builds')
  const natural = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) > 0
  let latest: PublicBuild | undefined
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
  return latest
}
export function latestBuild(feed: unknown, local: Stamp, now = Date.now()) {
  const latest = selectBuild(feed, now)
  const available = now - latest.created < retention
  const current = isCurrent(latest, local)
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

function isCurrent(latest: Stamp, local: Stamp) {
  return local.commit === latest.commit || (local.number > 0 && local.number >= latest.number)
}

export type BuildNotice = { number: number; kind: 'updated' | 'available' | 'source' }
export type BuildLog = {
  lastCheck?: number
  dismissed?: number
  latest?: PublicBuild
  installed?: Stamp
  previous?: string
}
const gitHash = (sha: unknown): sha is string => typeof sha === 'string' && /^[\da-f]{40}$/.test(sha)
function numbered(value?: Stamp): value is Stamp {
  return !!value && Number.isSafeInteger(value.number) && value.number > 0 && gitHash(value.commit)
}

// Record an actual version change once. Opening a second window, rebuilding
// from source or downgrading should never trigger a new release summary.
export function recordLaunch(log: BuildLog, local: Stamp) {
  if (!numbered(local)) return
  const old = log.installed
  if (numbered(old) && old.number >= local.number) return
  log.previous = numbered(old) && old.commit !== local.commit ? old.commit : undefined
  log.installed = local
}

export function buildNotice(log: BuildLog, local: Stamp, now = Date.now()): BuildNotice | undefined {
  const run = log.latest
  if (
    numbered(run) &&
    !isCurrent(run, local) &&
    run.number !== log.dismissed &&
    Number.isSafeInteger(run.id) &&
    run.id > 0 &&
    Number.isSafeInteger(run.created) &&
    run.created <= now + day &&
    now < run.created + retention
  ) {
    return { number: run.number, kind: local.number > 0 ? 'available' : 'source' }
  }
  if (
    numbered(local) &&
    log.installed?.number === local.number &&
    log.installed.commit === local.commit &&
    gitHash(log.previous)
  )
    return { number: local.number, kind: 'updated' }
  return undefined
}

export function summaryURL(log: BuildLog, local: Stamp) {
  if (buildNotice(log, local)?.kind === 'updated')
    return 'https://github.com/AndyTechCoder/arc/compare/' + log.previous + '...' + local.commit
  return undefined
}
