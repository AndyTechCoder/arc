import { batteryState, savingPower } from '../../shared/battery'
import { settingsEntry } from '../../shared/browserSettings'
import { get, toast, update } from '../store'
import { openURL } from './navigation'

interface Battery extends EventTarget {
  readonly charging: boolean
  readonly level: number
}

export function observeBattery() {
  const source = navigator as Navigator & { getBattery?: () => Promise<Battery> }
  // Only the trusted browser document subscribes. A desktop without battery
  // information continues at normal power, as does a charging laptop.
  void source
    .getBattery?.()
    .then((battery) => {
      const changed = () => {
        const before = get()
        const next = batteryState(battery.charging, battery.level)
        if (!next || next === before.battery) return
        update((s) => {
          s.battery = next
        })
        const state = get()
        const active = savingPower(state)
        if (
          savingPower(before) === active ||
          state.options.mode !== 'browser' ||
          state.intro ||
          !state.focused ||
          state.sheet ||
          state.panel
        )
          return
        toast(
          active ? 'Battery Saver Mode Activated' : 'Battery Saver Mode Deactivated',
          'Edit this setting',
          () => {
            const { url, title } = settingsEntry('performance')
            openURL(url, { title })
          },
        )
      }
      battery.addEventListener('chargingchange', changed)
      battery.addEventListener('levelchange', changed)
      changed()
    })
    .catch(() => {})
}
