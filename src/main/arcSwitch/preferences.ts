import type { Preferences, Profile } from '../../shared/types'
import { dict, list, pairs, string, unwrap } from '../../shared/arcFormat'
import { maxPreferencesSize, readArcPreferences } from '../preferenceReader'
import { readRegular, type SourceFolder } from './files'
import { archiveHours, profileDirectory, validHost } from './profiles'
import type { Location } from './source'

const toggles = [
  ['toolbar', 'topBarURLEnabled'],
  ['fullURL', 'toolbarShowFullURLsEnabledPreference'],
  ['warnBeforeQuit', 'shouldWarnBeforeQuitting'],
  ['littleArc', 'openExternalLinksInLittleBrowserEnabled'],
  ['pictureInPicture', 'autoPipGloballyDisabled', true],
  ['folderPreview', 'folderPreviewEnabled'],
  ['recentPreview', 'recentPagesPreviewEnabled'],
  ['dragFromTop', 'contentWindowDraggingEnabled'],
  ['sharedQuotes', 'shareQuoteLinkEnabled'],
  ['includeFavorites', 'excludeFavoritesInSwitchToNthTab', true],
  ['ninthItem', 'switchToNinthSidebarItemEnabled'],
  ['captureGesture', 'dragToCaptureDisabled', true],
  ['sounds', 'playUserInterfaceSoundsDisabled', true],
  ['haptics', 'tabReorderingHapticsDisabled', true],
  ['boosts', 'hasDisabledBoostsInPreferences', true],
] as const satisfies readonly [keyof Preferences, string, boolean?][]
const keys = new Set<string>([
  ...toggles.map(([, key]) => key),
  'autoArchiveTimeThresholdsPerProfile',
  'autoArchiveTimeThreshold',
  'autoArchiveLittleArcTimeThreshold',
  'appearance',
  'windowRestorationSetting',
  'translateNeverHosts',
  'autoPipDisabledForHosts',
  'topAppsBadgingDisabledHosts',
  'defaultNoteDocumentApp',
])
const names: Partial<Record<keyof Preferences, string>> = {
  toolbar: 'Show Toolbar',
  fullURL: 'Show full URLs',
  warnBeforeQuit: 'Warn before quitting',
  littleArc: 'Open external links in Little Arc',
  pictureInPicture: 'Automatic Picture in Picture',
  folderPreview: 'Folder previews',
  recentPreview: 'Recent page previews',
  dragFromTop: 'Drag from top edge',
  sharedQuotes: 'Share quotes',
  includeFavorites: 'Include Favorites in numbered shortcuts',
  ninthItem: 'Jump to ninth tab',
  captureGesture: 'Capture gesture',
  sounds: 'Interface sounds',
  haptics: 'Haptic feedback',
  boosts: 'Enable Boosts',
  peek: 'Peek',
  shiftPeek: 'Shift-click for Peek',
  optionLittle: 'Option-Command-click for Little Arc',
  appearance: 'Appearance',
  restoreTabs: 'Restore tabs on launch',
  littleArchiveHours: 'Little Arc archive interval',
  translateNeverHosts: 'Translation exceptions',
  tidyTabs: 'Tidy Tabs',
  tidyTitles: 'Tidy Titles',
  tidyDownloads: 'Tidy Downloads',
  hoverCards: '5-Second Previews',
  instantLinks: 'Instant Links',
}
export function preferenceLabels(settings: Partial<Preferences>) {
  return Object.entries(settings).map(([k, value]) => {
    const name = names[k as keyof Preferences] ?? k
    const detail =
      typeof value === 'boolean'
        ? value
          ? 'On'
          : 'Off'
        : Array.isArray(value)
          ? value.length + ' sites'
          : k === 'littleArchiveHours'
            ? value + ' hours'
            : String(value)
    return name + ' · ' + detail
  })
}

function hostList(raw: unknown) {
  const result = new Set<string>()
  const entries = Array.isArray(raw)
    ? list(raw)
    : Object.entries(dict(raw))
        .filter(([, v]) => v === true)
        .map(([k]) => k)
  for (const entry of entries.slice(0, 2000)) {
    const host = validHost(string(entry).toLowerCase())
    if (host) result.add(host)
  }
  return [...result]
}
export function decodePreferences(bytes?: Buffer) {
  const extra = new Map<string, unknown>()
  const value = bytes && readArcPreferences(bytes, { names: keys, values: extra })
  const settings: Partial<Preferences> = value?.values ?? {}
  // System-wide shortcuts and features that contact a service require
  // separate opt-in. The single-file preferences screen offers those.
  delete settings.globalLittle
  if (value?.inferredShift) delete settings.shiftPeek
  for (const k of ['hoverCards', 'instantLinks', 'tidyTitles', 'tidyDownloads'] as const)
    if (settings[k]) delete settings[k]
  for (const [key, name, negative] of toggles) {
    const enabled = extra.get(name)
    if (typeof enabled === 'boolean') settings[key] = negative ? !enabled : enabled
  }
  const appearance = string(extra.get('appearance')).toLowerCase()
  if (appearance === 'light' || appearance === 'dark') settings.appearance = appearance
  if (['system', 'auto', 'usesystemsetting'].includes(appearance)) settings.appearance = 'auto'
  const restore = extra.get('windowRestorationSetting')
  if (restore === 'preserveTabsAndWindows' || restore === 'closeTabsAndWindows')
    settings.restoreTabs = restore === 'preserveTabsAndWindows'
  const interval = archiveHours(extra.get('autoArchiveLittleArcTimeThreshold'))
  if (interval !== undefined) settings.littleArchiveHours = interval
  const never = hostList(extra.get('translateNeverHosts'))
  if (never.length) settings.translateNeverHosts = never
  const globalHours = archiveHours(extra.get('autoArchiveTimeThreshold'))
  const hours = new Map<string, number>()
  for (const [key, v] of pairs(extra.get('autoArchiveTimeThresholdsPerProfile'))) {
    const profile = profileDirectory(key)
    const h = archiveHours(unwrap(v))
    if (profile && h !== undefined) hours.set(profile, h)
  }
  const app = extra.get('defaultNoteDocumentApp')
  const choices: NonNullable<Profile['noteProvider']>[] = [
    'Confluence Page',
    'Google Doc',
    'Notion Page',
    'Word Doc',
  ]
  const provider = choices.find((name) => name === app)
  return {
    settings,
    hours,
    globalHours,
    provider,
    pip: hostList(extra.get('autoPipDisabledForHosts')),
    badging: hostList(extra.get('topAppsBadgingDisabledHosts')),
  }
}

export function preferences(files: SourceFolder, where: Location) {
  const name = 'company.thebrowser.Browser.plist'
  return (
    files.optional('Arc preferences', () => {
      const bytes = files.isStandard(where.standard)
        ? readRegular(where.preferences, maxPreferencesSize)
        : files.bytes([name], maxPreferencesSize)
      return decodePreferences(bytes)
    }) ?? decodePreferences()
  )
}
