import type { Preferences } from './types'

// In display order. The master button and feature defaults use this same list.
export const maxFeatures = [
  ['tidyTabs', 'Tidy Tabs'],
  ['instantLinks', 'Instant Links'],
  ['hoverCards', '5-Second Previews'],
  ['tidyTitles', 'Tidy Tab Titles'],
  ['tidyDownloads', 'Tidy Downloads'],
  ['chatGPT', 'ChatGPT in the Command Bar'],
] as const
export type MaxFeature = (typeof maxFeatures)[number][0]

// Only an explicit future opt-in enables a feature introduced after the
// workspace was saved. Never change an existing per-feature choice.
export function maxDefaults(prior?: Partial<Preferences>): Record<MaxFeature, boolean> {
  const active = prior?.maxAutoOptIn === true
  return Object.fromEntries(maxFeatures.map(([key]) => [key, prior?.[key] ?? active])) as Record<
    MaxFeature,
    boolean
  >
}

export function maxEnabled(
  state: { data: { settings: Preferences }; maxDisabledByPolicy?: boolean },
  key: MaxFeature,
) {
  return !state.maxDisabledByPolicy && state.data.settings[key]
}
