import type { Preferences } from './types'

export const arcSwitches = [
  ['peek', 'modalEnabled'],
  ['shiftPeek', 'shiftClickModalEntryPointEnabled'],
  ['optionLittle', 'optionCommandClickLittleArcEntryPointEnabled'],
  ['globalLittle', 'globalLittleBrowserHotkeyEnabled'],
  ['saveCaptureToLibrary', 'saveCaptureToLibrary'],
  ['offerGitHubFolder', 'hasTurnedOffGithubLiveFolder', true],
  ['pictureOnAppSwitch', 'autoPIPOnAppSwitchDisabled', true],
  ['tidyTabs', 'tidyTabsEnabled'],
  ['tidyTitles', 'renamePinnedTabsEnabled'],
  ['tidyDownloads', 'renameDownloadsEnabled'],
  ['hoverCards', 'hoverCardsEnabled'],
  ['instantLinks', 'instantLinksEnabled'],
  ['chatGPT', 'gptSiteSearchEnabled'],
  ['maxAutoOptIn', 'arcMaxAutoOptInEnabled'],
  ['shareTheme', 'themeToCSSSharingAllowed'],
  ['autoCheckUpdates', 'automaticallyUpdateArc'],
] as const satisfies readonly [keyof Preferences, string, boolean?][]

export type ArcSwitch = (typeof arcSwitches)[number][0]
export type ArcSwitches = Partial<Pick<Preferences, ArcSwitch>>
export type ArcSettingsPreview = {
  ticket: string
  values: ArcSwitches
  inferredShift: boolean
}

export function switchChanges(current: Preferences, values: ArcSwitches): ArcSwitch[] {
  return arcSwitches.flatMap(([name]) =>
    typeof values[name] === 'boolean' && current[name] !== values[name] ? [name] : [],
  )
}

export function needsReview(key: ArcSwitch, enabled: boolean, inferredShift: boolean) {
  // Arc updated the app. A daily build check is a different choice in either direction.
  if (key === 'autoCheckUpdates' || (key === 'shiftPeek' && inferredShift)) return true
  return enabled && !['peek', 'shiftPeek', 'optionLittle', 'tidyTabs'].includes(key)
}

export function suggestedSwitches(current: Preferences, preview: ArcSettingsPreview) {
  return switchChanges(current, preview.values).filter((key) => {
    // Don't opt people into network requests, automatic renaming or a
    // system-wide shortcut or showing video over other apps based on an
    // old file. Always ask about guesses.
    return !needsReview(key, !!preview.values[key], preview.inferredShift)
  })
}
