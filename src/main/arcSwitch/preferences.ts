import { providerID, type DNSReview } from '../../shared/dns'
import { memoryLevel } from '../../shared/memorySaver'
import { calendarChoices } from './calendars'
import { localDay } from '../../shared/membership'
import { appIconIndex, appIcons } from '../../shared/appIcons'
import { panelWidth } from '../../shared/extensionPanel'
import { archivePeriod } from '../../shared/workspace'
import { pictureDescription, readArcPicture, type ArcPicturePosition } from '../../shared/arcPicture'
import type { Preferences, Profile } from '../../shared/types'
import { dict, list, pairs, string, unwrap, type Dict } from '../../shared/arcFormat'
import { readLittleSize } from '../littleSize'
import { maxPreferencesSize, readArcPreferences } from '../preferenceReader'
import { arcSwitches, needsReview, type ArcSwitches } from '../../shared/arcPreferences'
import { MB, readRegular, type SourceFolder } from './files'
import {
  arcLanguageChoices,
  archiveHours,
  savedInterval,
  validHost,
  type ArchiveInterval,
} from './profiles'
import { directoryName, savedDirectory } from '../../shared/arcProfile'
import type { Location } from './source'

// "hardware_acceleration_mode_previous" describes an earlier launch.
// Only the explicit choice in Local State belongs in the review.
export function graphicsReview(localState: Dict) {
  const value = dict(localState.hardware_acceleration_mode).enabled
  return typeof value === 'boolean' ? value : undefined
}

// Chromium can also store multiple servers, custom credentials and policy
// configurations here. Never infer a provider from its hostname or transport
// any part of an unrecognized template to the renderer or Library.
export function dnsReview(localState: Dict): DNSReview | undefined {
  const { mode, templates } = dict(localState.dns_over_https)
  if (mode === 'off') return mode
  if (mode === 'automatic') return templates === undefined || templates === '' ? mode : 'custom'
  if (mode === 'secure') return providerID(templates)
  return undefined
}

const toggles = [
  ['toolbar', 'topBarURLEnabled'],
  ['showSingleSpaceHeader', 'showSpaceHeaderOnSingleUnnamedSpaces'],
  ['fullURL', 'toolbarShowFullURLsEnabledPreference'],
  ['warnBeforeQuit', 'shouldWarnBeforeQuitting'],
  ['warnBeforeProfileMove', 'shouldBypassConfirmInterProfileMoveDialog', true],
  ['littleArc', 'openExternalLinksInLittleBrowserEnabled'],
  ['pictureInPicture', 'autoPipGloballyDisabled', true],
  ['folderPreview', 'folderPreviewEnabled'],
  ['suggestionsNoticeDismissed', 'commandBarSearchSuggestionsPrivacyHasBeenExplicitlyDismissed'],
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
// App previews are reviewed independently. They can contact the named
// services when you hover a tab after signing in.
const previewToggles = [
  ['gmailPreview', 'gmailPreviewEnabled'],
  ['googleCalendarPreview', 'calendarPreviewEnabled'],
  ['notionCalendarPreview', 'cronPreviewEnabled', 'notionCalendarPreviewEnabled'],
  ['outlookCalendarPreview', 'outlookCalendarPreviewEnabled'],
  ['outlookMailPreview', 'outlookEmailPreviewEnabled'],
] as const satisfies readonly [keyof Preferences, string, ...string[]][]
const keys = new Set<string>([
  ...previewToggles.flatMap(([, ...keys]) => keys),
  ...toggles.map(([, key]) => key),
  'eligibleToSeeAutoArchiveEducationBanner',
  'hasHiddenSidebarWithGesture',
  'captureShortcutLastSeen',
  'autoArchiveTimeThresholdsPerProfile',
  'autoArchiveTimeThreshold',
  'autoArchiveLittleArcTimeThreshold',
  'appearance',
  'windowRestorationSetting',
  'currentThemeEditorPresetPage',
  'extensionSidePanelPreferredWidth',
  'portraitCaptureBackground',
  'portraitCaptureColorPercentage',
  'portraitCaptureHidesWatermark',
  'currentAppIconName',
  'localSignupDate',
  'translateNeverHosts',
  'translateSourceLanguagesAlwaysOrNever',
  'developerModeEnabledForHosts',
  'whatsAppBadgeEnabled',
  'twitterBadgeEnabled',
  'autoPipDisabledForHosts',
  'autoPipDisabledDeadlines',
  'LittleBrowserWindow_size',
  'LastVideoPIPPosition',
  'LastDocumentPIPPosition',
  'LastPiPPosition',
  'profileOrdering',
  'shouldBypassConfirmLittleBrowserProfileDialog',
  'domainToProfilePreferences',
  'topAppsBadgingDisabledHosts',
  'topAppsSubtitleDisabledHosts',
  'liveCalendarPreviewPreferences',
  'liveCalendarBadgePreferences',
  'liveCalendarNotificationPreferences',
  'topAppsEmptyStateDismissedForProfiles',
  'topAppsEmptyStateDismissed',
  'defaultNoteDocumentApp',
])
const names: Partial<Record<keyof Preferences, string>> = {
  toolbar: 'Show Toolbar',
  showSingleSpaceHeader: 'Show header for one unnamed Space',
  fullURL: 'Show full URLs',
  warnBeforeQuit: 'Warn before quitting',
  warnBeforeProfileMove: 'Warn before moving tabs between Profiles',
  littleArc: 'Open external links in Little Arc',
  pictureInPicture: 'Automatic Picture in Picture',
  pictureOnAppSwitch: 'Picture in Picture over other apps',
  saveCaptureToLibrary: 'Save Captures to Library',
  offerGitHubFolder: 'Suggest GitHub Live Folders',
  videoPosition: 'Mini Video Player',
  documentPosition: 'Floating call window',
  folderPreview: 'Folder previews',
  suggestionsNoticeDismissed: 'Hide the Search Suggestions info button',
  recentPreview: 'Recent page previews',
  themePresetPage: 'Last Space color palette',
  extensionPanelWidth: 'Extension side panel width',
  icon: 'App icon',
  dragFromTop: 'Drag from top edge',
  sharedQuotes: 'Share quotes',
  includeFavorites: 'Include Favorites in numbered shortcuts',
  ninthItem: 'Jump to ninth tab',
  captureGesture: 'Capture gesture',
  portrait: 'Portrait Capture',
  sounds: 'Interface sounds',
  haptics: 'Haptic feedback',
  boosts: 'Enable Boosts',
  peek: 'Peek',
  shiftPeek: 'Shift-click for Peek',
  optionLittle: 'Option-Command-click for Little Arc',
  appearance: 'Appearance',
  performanceAlerts: 'Performance issue alerts',
  freezeBackgroundTabs: 'Pause busy background tabs',
  inactiveTabAppearance: 'Inactive tabs appearance',
  sleepMinutes: 'Memory Saver',
  energySaver: 'Energy Saver',
  clipboardConfirmations: 'Copied to clipboard confirmations',
  saveWhenUnplugged: 'Save energy when unplugged',
  gmailPreview: 'Google Mail',
  googleCalendarPreview: 'Google Calendar',
  outlookCalendarPreview: 'Outlook Calendar',
  outlookMailPreview: 'Outlook Mail',
  notionCalendarPreview: 'Notion Calendar',
  restoreTabs: 'Restore tabs on launch',
  littleArchiveHours: 'Little Arc archive interval',
  translateNeverHosts: 'Translation exceptions',
  tidyTabs: 'Tidy Tabs',
  tidyTitles: 'Tidy Titles',
  tidyDownloads: 'Tidy Downloads',
  hoverCards: '5-Second Previews',
  instantLinks: 'Instant Links',
  chatGPT: 'ChatGPT in the Command Bar',
  maxAutoOptIn: 'Future Max features',
  shareTheme: 'Share theme colors with websites',
  autoCheckUpdates: 'Automatically check for updates',
}
// Arc saves each control as it changes. A missing key says nothing about
// the corresponding control in the destination browser.
type SwitchPreferences = Omit<Partial<Preferences>, 'portrait'> & {
  portrait?: Partial<Preferences['portrait']>
}
function portraitChoices(extra: Map<string, unknown>) {
  const choices: Partial<Preferences['portrait']> = {}
  const mode = extra.get('portraitCaptureBackground')
  if (mode === 0 || mode === 1 || mode === 2)
    choices.mode = (['site', 'color', 'wallpaper'] as const)[mode]
  const value = extra.get('portraitCaptureColorPercentage')
  if (typeof value === 'number' && value >= 0 && value <= 1) choices.value = value
  const hidden = extra.get('portraitCaptureHidesWatermark')
  if (typeof hidden === 'boolean') choices.watermark = !hidden
  return Object.keys(choices).length ? choices : undefined
}

// Arc stores this animation choice among many unrelated experiments.
// Keep only one exact, unambiguous string value from the local snapshot.
export function launchPreference(files: SourceFolder): SwitchPreferences {
  const { flags } = files.json(['StorableFeatureFlags.json'], 2 * MB, 'Launch animation')
  if (!Array.isArray(flags) || flags.length > 4096) return {}
  let enabled: boolean | undefined
  for (const raw of flags) {
    const { id, value } = dict(raw)
    if (id !== 'software-update-relaunch-animation-enabled') continue
    if (enabled !== undefined || (value !== 'true' && value !== 'false')) return {}
    enabled = value === 'true'
  }
  return enabled === undefined ? {} : { launchShimmer: enabled }
}

export function preferenceLabels(settings: SwitchPreferences) {
  return Object.entries(settings).map(([k, value]) => {
    const name = names[k as keyof Preferences] ?? k
    if (k === 'memorySaver' && settings.memorySaver) {
      const title = memoryLevel(settings)?.title ?? 'Custom timer'
      return 'Memory Saver · ' + (settings.memorySaver.enabled ? title : 'Off (' + title + ')')
    }
    if (k === 'launchShimmer')
      return value ? 'Launch animation · Every launch' : 'Launch animation · After updates only'
    if (k === 'sidebarHintSeen') return 'Sidebar shortcut hint · Already shown'
    if (k === 'captureHintSeen') return 'Capture gesture hint · Already shown'
    if (k === 'icon' && typeof value === 'number' && appIcons[value])
      return name + ' · ' + appIcons[value].title
    if (k === 'portrait' && settings.portrait) {
      const { mode, value, watermark } = settings.portrait
      const backgrounds = {
        site: 'Website Color',
        color: 'Custom Color',
        wallpaper: 'Desktop Wallpaper',
        theme: 'Space Theme',
      }
      const parts = []
      if (mode) parts.push(backgrounds[mode])
      if (value !== undefined) parts.push('Color slider ' + Math.round(value * 10000) / 100 + '%')
      if (watermark !== undefined) parts.push(watermark ? 'Watermark on' : 'Watermark off')
      return name + ' · ' + parts.join(', ')
    }
    if (k === 'extensionPanelWidth') return name + ' · ' + value + ' pt'
    if ((k === 'videoPosition' || k === 'documentPosition') && value)
      return name + ' · ' + pictureDescription(value as ArcPicturePosition)
    const detail =
      typeof value === 'boolean'
        ? value
          ? 'On'
          : 'Off'
        : Array.isArray(value)
          ? value.length + ' sites'
          : k === 'sleepMinutes'
            ? value
              ? value + ' minutes'
              : 'Off'
            : k === 'littleArchiveHours'
              ? archivePeriod(Number(value))
              : String(value)
    return name + ' · ' + detail
  })
}

// Little Arc records the original link's host and a Profile directory.
// Only an exact host can become a preference. Colliding spellings cannot
// silently move the next external link into a different Profile.
function littleSites(raw: unknown) {
  const assignments = new Map<string, string | null>()
  const byProfile = new Map<string, string[]>()
  let skipped = 0
  const entries = Object.entries(dict(raw))
  if (entries.length > 2048) return { byProfile, skipped: entries.length }
  for (const [site, profile] of entries) {
    const host = validHost(site.toLowerCase())?.replace(/^www\./, '')
    if (
      !host ||
      host.startsWith('www.') ||
      host.endsWith('.') ||
      (!host.startsWith('[') && host.split('.').some((label) => !/^[a-z0-9_-]{1,63}$/.test(label)))
    ) {
      skipped++
      continue
    }
    if (
      typeof profile !== 'string' ||
      !directoryName(profile) ||
      (assignments.has(host) && assignments.get(host) !== profile)
    ) {
      assignments.set(host, null)
      skipped++
    } else assignments.set(host, profile)
  }
  for (const [host, directory] of assignments) {
    if (!directory) continue
    const list = byProfile.get(directory) ?? []
    list.push(host)
    byProfile.set(directory, list)
  }
  for (const list of byProfile.values()) list.sort()
  return { byProfile, skipped }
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
// Chromium registers these browser-wide settings in Local State. An experiment ID,
// deprecated state or missing interval is not a user-selected duration.
export function localPreferences(localState: Dict) {
  const tuning = dict(localState.performance_tuning)
  const memory = dict(tuning.high_efficiency_mode)
  const power = dict(tuning.battery_saver_mode).state
  const ring = dict(tuning.discard_ring_treatment).enabled
  const intervention = dict(tuning.intervention_notification).enabled
  const freezing = dict(tuning.tab_freezing).enabled
  const prefs: Partial<Preferences> = {}
  const confirm = dict(localState.browser).confirm_to_quit
  if (typeof confirm === 'boolean') prefs.warnBeforeQuit = confirm
  const alerts = dict(dict(localState.settings).toast).alert_level
  if (alerts === 0 || alerts === 1) prefs.clipboardConfirmations = alerts === 0
  if (typeof intervention === 'boolean') prefs.performanceAlerts = intervention
  if (typeof freezing === 'boolean') prefs.freezeBackgroundTabs = freezing
  if (typeof ring === 'boolean') prefs.inactiveTabAppearance = ring
  if (power === 0 || power === 1 || power === 2) {
    prefs.energySaver = power !== 0
    if (power !== 0) prefs.saveWhenUnplugged = power === 2
  }
  // Current Arc writes a level. The old timer can still be present,
  // even after the level was changed. State 1 was migrated to On.
  const level = memory.aggressiveness
  const minutes = memory.time_before_discard_in_minutes
  const enabled =
    memory.state === 0
      ? false
      : memory.state === 1 || memory.state === 2
        ? true
        : memory.state === undefined && typeof memory.enabled === 'boolean'
          ? memory.enabled
          : undefined
  if (
    (level === 0 || level === 1 || level === 2) &&
    (enabled !== undefined || memory.state === undefined)
  ) {
    prefs.memorySaver = { level, enabled: enabled ?? false }
  } else if (enabled === false) prefs.sleepMinutes = 0
  else if (enabled) {
    if (typeof minutes === 'number' && [5, 15, 30, 60, 120, 240, 360].includes(minutes))
      prefs.sleepMinutes = minutes
    else prefs.memorySaver = { level: 1, enabled: true }
  }
  return prefs
}
// A set contains only the Profiles that closed the Favorites invitation.
// A keyed value can also explicitly leave it visible. Never use these
// identifiers to open directories or to create extra Profiles.
function favoritesInvitation(extra: Map<string, unknown>) {
  const values = new Map<string, boolean>()
  const raw = unwrap(extra.get('topAppsEmptyStateDismissedForProfiles'))
  if (raw === undefined) {
    const old = extra.get('topAppsEmptyStateDismissed')
    if (typeof old === 'boolean') values.set('Default', old)
  } else if (Array.isArray(raw) && !raw.some((v) => typeof v === 'boolean')) {
    if (raw.length > 500) return
    for (const entry of raw) {
      const directory = savedDirectory(entry)
      if (!directory) return
      values.set(directory, true)
    }
    return { values, unlisted: false }
  } else {
    for (const [key, value] of pairs(raw).slice(0, 500)) {
      const directory = savedDirectory(key)
      if (directory && typeof value === 'boolean') values.set(directory, value)
    }
  }
  return { values, unlisted: undefined }
}
// Older versions of Arc could turn automatic entry off for one day.
// Accept a plist Date or the corresponding Swift Codable value. A stale
// backup or a mismatched time base must never create a permanent exception.
function picturePauses(raw: unknown, blocked: string[], now: number) {
  const deadlines = new Map<string, number>()
  const permanent = new Set(blocked)
  for (const [key, value] of pairs(raw).slice(0, 2000)) {
    const host = validHost(string(key).toLowerCase())
    if (!host || permanent.has(host)) continue
    const saved = unwrap(value)
    const until =
      saved instanceof Date
        ? saved.getTime()
        : typeof saved === 'number'
          ? Math.round((saved + 978307200) * 1000)
          : typeof saved === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,6})?Z$/.test(saved)
            ? Date.parse(saved)
            : NaN
    if (Number.isSafeInteger(until) && until > now && until - now <= 26 * 3600000)
      deadlines.set(host, until)
  }
  return deadlines
}

export function decodePreferences(bytes?: Buffer, now = Date.now()) {
  const extra = new Map<string, unknown>()
  const value = bytes && readArcPreferences(bytes, { names: keys, values: extra })
  const settings: SwitchPreferences = value?.values ?? {}
  const portrait = portraitChoices(extra)
  if (portrait) settings.portrait = portrait
  // Never enable automatic renaming, sharing, service requests or a
  // system-wide shortcut through the general preferences checkbox.
  const optional: ArcSwitches = {}
  for (const [key] of arcSwitches) {
    const saved = settings[key]
    if (typeof saved !== 'boolean') continue
    if (key === 'globalLittle' || needsReview(key, saved, !!value?.inferredShift)) {
      optional[key] = saved
      delete settings[key]
    }
  }
  for (const [key, name, negative] of toggles) {
    const enabled = extra.get(name)
    if (typeof enabled === 'boolean') settings[key] = negative ? !enabled : enabled
  }
  // An old sidebar backup should never rearm a hint the user has seen here.
  if (extra.get('hasHiddenSidebarWithGesture') === true) settings.sidebarHintSeen = true
  const captureSeen = extra.get('captureShortcutLastSeen')
  if (captureSeen instanceof Date && captureSeen.getFullYear() >= 2019 && captureSeen.getTime() <= now)
    settings.captureHintSeen = true
  const icon = appIconIndex(extra.get('currentAppIconName'))
  if (icon !== undefined) settings.icon = icon
  const width = extra.get('extensionSidePanelPreferredWidth')
  if (typeof width === 'number' && Number.isFinite(width) && width > 0)
    settings.extensionPanelWidth = panelWidth(width)
  const page = extra.get('currentThemeEditorPresetPage')
  if (typeof page === 'number' && Number.isInteger(page) && page >= 0 && page < 5)
    settings.themePresetPage = page
  const videoPosition = readArcPicture(extra.get('LastVideoPIPPosition') ?? extra.get('LastPiPPosition'))
  if (videoPosition) settings.videoPosition = videoPosition
  const documentPosition = readArcPicture(extra.get('LastDocumentPIPPosition'))
  if (documentPosition) settings.documentPosition = documentPosition
  const previews: Partial<Preferences> = {}
  for (const [k, ...names] of previewToggles) {
    // The Arc 1.178.2 defaults and preview switch use both Cron and
    // Notion names. Keep a single choice. Never let one entry turn
    // service access on over a disabled or ambiguous one.
    const values = names.filter((name) => extra.has(name)).map((name) => extra.get(name))
    if (values.includes(false)) previews[k] = false
    else if (values.length && values.every((v) => v === true)) previews[k] = true
  }
  const appearance = string(extra.get('appearance')).toLowerCase()
  if (appearance === 'nsappearancenamedarkaqua') settings.appearance = 'dark'
  if (appearance === 'nsappearancenameaqua') settings.appearance = 'light'
  if (appearance === 'light' || appearance === 'dark') settings.appearance = appearance
  if (['system', 'auto', 'usesystemsetting'].includes(appearance)) settings.appearance = 'auto'
  const restore = extra.get('windowRestorationSetting')
  if (restore === 'preserveTabsAndWindows' || restore === 'closeTabsAndWindows')
    settings.restoreTabs = restore === 'preserveTabsAndWindows'
  const interval = archiveHours(extra.get('autoArchiveLittleArcTimeThreshold'))
  if (interval !== undefined) settings.littleArchiveHours = interval
  const never = hostList(extra.get('translateNeverHosts'))
  if (never.length) settings.translateNeverHosts = never
  const globalHours = savedInterval(extra.get('autoArchiveTimeThreshold'))
  const hours = new Map<string, ArchiveInterval>()
  for (const [key, v] of pairs(extra.get('autoArchiveTimeThresholdsPerProfile'))) {
    const profile = savedDirectory(key)
    if (!profile) continue
    const h = savedInterval(v, hours.get(profile))
    if (h !== undefined) hours.set(profile, h)
  }
  // A present host list, even if empty, supersedes the older switches.
  const badging = hostList(extra.get('topAppsBadgingDisabledHosts'))
  if (!extra.has('topAppsBadgingDisabledHosts')) {
    if (extra.get('whatsAppBadgeEnabled') === false) badging.push('web.whatsapp.com')
    if (extra.get('twitterBadgeEnabled') === false)
      for (const host of ['twitter.com', 'x.com']) badging.push(host, 'www.' + host, 'mobile.' + host)
  }
  const app = extra.get('defaultNoteDocumentApp')
  const choices: NonNullable<Profile['noteProvider']>[] = [
    'Confluence Page',
    'Google Doc',
    'Notion Page',
    'Word Doc',
  ]
  const provider = choices.find((name) => name === app)
  const pip = hostList(extra.get('autoPipDisabledForHosts'))
  const bypass = extra.get('shouldBypassConfirmLittleBrowserProfileDialog')
  // Only Arc's typed local preference is a candidate. Do not infer a day
  // from an account, card file metadata, installation or first visit.
  const signup = extra.get('localSignupDate')
  const cardDate =
    signup instanceof Date && signup.getTime() <= now && signup.getFullYear() >= 2019
      ? localDay(signup)
      : undefined
  return {
    settings,
    cardDate,
    optional: Object.keys(optional).length
      ? { values: optional, inferredShift: !!value?.inferredShift }
      : undefined,
    previews,
    profileOrder: extra.get('profileOrdering'),
    askLittleProfile: typeof bypass === 'boolean' ? !bypass : undefined,
    littleSites: littleSites(extra.get('domainToProfilePreferences')),
    hours,
    globalHours,
    provider,
    littleWindowSize: readLittleSize(extra.get('LittleBrowserWindow_size')),
    archiveNoticeSeen: extra.get('eligibleToSeeAutoArchiveEducationBanner') === false,
    pip,
    picturePauses: picturePauses(extra.get('autoPipDisabledDeadlines'), pip, now),
    badging,
    calendars: calendarChoices(extra, hostList(extra.get('topAppsSubtitleDisabledHosts'))),
    languages: arcLanguageChoices(extra.get('translateSourceLanguagesAlwaysOrNever')),
    developerHosts: hostList(extra.get('developerModeEnabledForHosts')),
    favoritesInvitation: favoritesInvitation(extra),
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
