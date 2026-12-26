import type { Preferences } from '../shared/types'
import { maxFeatures, type MaxFeature } from '../shared/max'
import { appKit } from './appKit'
import type { WindowContext } from './windows'

// This is a restriction on use, independent of any workspace. In
// particular it must never be serialized into a backup or restored from one.
export function maxDisabledByPolicy() {
  if (process.platform !== 'darwin' || !process.versions.electron) return false
  try {
    // Don't assume network features are permitted when the bundled AppKit
    // helper is unavailable.
    return appKit?.maxDisabledByPolicy?.() !== false
  } catch {
    return true
  }
}

export function canUseMax(ctx: WindowContext, feature: MaxFeature) {
  return ctx.store.data.settings[feature] && !maxDisabledByPolicy()
}

// Avoid overwriting a user's inactive choices when importing preferences.
export function availableSettings<T extends Partial<Pick<Preferences, MaxFeature | 'maxAutoOptIn'>>>(
  values: T,
) {
  if (!maxDisabledByPolicy()) return values
  const allowed = { ...values }
  for (const [key] of maxFeatures) delete allowed[key]
  delete allowed.maxAutoOptIn
  return allowed
}
