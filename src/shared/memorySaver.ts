import type { Preferences } from './types'

// Chromium 156's MemorySaverModePolicy uses both time since the tab
// stopped being visible and how often the user returned to it.
export const memoryLevels = [
  {
    title: 'Moderate',
    minutes: 360,
    revisits: 5,
    description: 'Get moderate memory savings. Your tabs become inactive after a longer period of time.',
  },
  {
    title: 'Balanced',
    minutes: 240,
    revisits: 15,
    description:
      'Get balanced memory savings. Your tabs become inactive after an optimal period of time.',
  },
  {
    title: 'Maximum',
    minutes: 120,
    revisits: 15,
    description: 'Get maximum memory savings. Your tabs become inactive after a shorter period of time.',
  },
] as const

export type MemoryLevel = 0 | 1 | 2
export type MemorySaver = { level: MemoryLevel | 'timer'; enabled: boolean }

type Timing = Pick<Preferences, 'sleepMinutes' | 'memorySaver'>

export function memoryLevel(settings: Pick<Preferences, 'memorySaver'>) {
  const level = settings.memorySaver?.level
  return level === 0 || level === 1 || level === 2 ? memoryLevels[level] : undefined
}

export function sleepDelay(settings: Timing, savingPower = false) {
  if (settings.memorySaver?.enabled === false) return 0
  // Older workspaces specify a custom timer. A zero value meant Off.
  const minutes = memoryLevel(settings)?.minutes ?? settings.sleepMinutes
  return savingPower ? Math.min(5, minutes) : minutes
}
