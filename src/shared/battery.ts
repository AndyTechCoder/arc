import type { Preferences } from './types'

// Only the browser shell needs to distinguish these states. Never write a
// charge level, remaining time or a power event log to the workspace.
export type BatteryState = 'charging' | 'low' | 'unplugged'
export function batteryState(charging: boolean, level: number): BatteryState | undefined {
  if (typeof charging !== 'boolean' || !Number.isFinite(level) || level < 0 || level > 1) return
  return charging ? 'charging' : level <= 0.2 ? 'low' : 'unplugged'
}

export function savingPower(state: {
  battery?: BatteryState
  data: { settings: Pick<Preferences, 'energySaver' | 'saveWhenUnplugged'> }
}) {
  const { energySaver, saveWhenUnplugged } = state.data.settings
  return (
    !!energySaver &&
    (state.battery === 'low' || (state.battery === 'unplugged' && saveWhenUnplugged === true))
  )
}
