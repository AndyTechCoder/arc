import type { Preferences, ID } from './types'
import { sleepDelay } from './memorySaver'

type Settings = Pick<
  Preferences,
  'performanceAlerts' | 'freezeBackgroundTabs' | 'sleepMinutes' | 'memorySaver'
>

export function autoPause(settings: Settings) {
  return settings.freezeBackgroundTabs !== false && sleepDelay(settings) > 0
}

export function monitorCPU(settings: Settings) {
  return settings.performanceAlerts === true || autoPause(settings)
}

export interface PerformanceNotice {
  at: number
  profileId: ID
  paused: boolean
  tabs: { pageId: ID; guestId: number }[]
}

// Keep only local timestamps during this run. Don't persist a user's
// engagement history or import another browser's notification telemetry.
export function recordNotice(prior: readonly number[], now: number) {
  const hour = 3600_000
  const recent = prior.filter((t) => now - t < 7 * 24 * hour)
  if (
    recent.length >= 21 ||
    recent.some((t) => now - t < hour) ||
    recent.filter((t) => now - t < 24 * hour).length >= 3
  )
    return
  return [...recent, now]
}

// Chromium reports process time in seconds across all cores. One fully
// occupied core adds one CPU second per second of elapsed wall time.
export const sampleInterval = 15_000
export interface CPUSample {
  pid: number
  created: number
  at: number
  seconds: number
}
export type CPUHistory = CPUSample & { busy: number }
export function sampleBackground(
  previous: CPUHistory | undefined,
  now: CPUSample,
): CPUHistory | undefined {
  if (
    !Number.isSafeInteger(now.pid) ||
    now.pid <= 0 ||
    !Number.isFinite(now.created) ||
    now.created <= 0 ||
    !Number.isFinite(now.at) ||
    !Number.isFinite(now.seconds) ||
    now.seconds < 0
  )
    return
  const fresh = { ...now, busy: 0 }
  if (!previous || previous.pid !== now.pid || previous.created !== now.created) return fresh
  const elapsed = now.at - previous.at
  // Reset after sleep or an interrupted sample. Don't extrapolate a short
  // burst during startup or switching into sustained background work.
  if (elapsed < sampleInterval * 0.9 || elapsed > sampleInterval * 1.5) return fresh
  const used = (now.seconds - previous.seconds) * 1000
  if (used < 0.7 * elapsed) return fresh
  return { ...now, busy: previous.busy + 1 }
}
export function sustainedCPU(sample?: CPUHistory) {
  return !!sample && sample.busy >= 3
}
