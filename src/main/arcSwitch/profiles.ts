import { readPresentation, requestKinds } from '../../shared/requestPresentation'
import { dict, list, pairs, string, unwrap, type Dict } from '../../shared/arcFormat'
import { chromiumPageFormat } from '../../shared/pageFormats'
import { timePeriod } from '../../shared/browsingData'
import { profilePalette, profileSeed, type ProfileColor } from '../../shared/profileColor'
import { builtInAvatar } from '../../shared/profileAvatar'
import { readRestrictions } from './restrictions'
import { formatterID, readFormatter } from './formatter'
import { savedFillBlocks } from '../../shared/fillBlocks'
import { engagementScores } from './engagement'
import { customSearch, installedEngine } from './engines'
import { savedDirectory, savedOwner, unboxProfile } from '../../shared/arcProfile'
import { requestsNativeMessaging, type ArcSiteLimits } from '../../shared/extensionCompatibility'
import { searchOverride } from '../extensionAccess'
import { extensionStroke, validExtensionStroke } from '../../shared/extensionActions'
import type { SwitchExtension, SwitchCookieReview } from '../../shared/arcSwitch'
import type { Profile, SitePreferences } from '../../shared/types'
import { webURL } from '../../shared/urls'
import { panelURL } from '../../shared/extensionPanel'
import { handlerLimit, handlerTemplate } from '../../shared/protocolHandlers'
import { languageCode, type TranslationRules } from '../../shared/languages'
import { languageOrder } from '../../shared/webLanguages'
import { fallbackEncoding } from '../../shared/pageDefaults'
import { isRtcPolicy } from '../../shared/rtcPolicy'
import { activeSites } from '../../shared/activeSites'
import { familyName, fontFields, fontScript, fontSize, type PageFonts } from '../../shared/pageFonts'
import { zoomSteps } from '../../shared/pageZoom'
import { type SourceFolder, label, directoryName } from './files'
import { savedExtensionTitle } from './extensionNames'

const storeID = /^[a-p]{32}$/
const hours = new Map<string, number>([
  ['thirtyMinutes', 0.5],
  ['oneHour', 1],
  ['sixHours', 6],
  ['twelveHours', 12],
  ['twentyFourHours', 24],
  ['sevenDays', 168],
  ['thirtyDays', 720],
  ['never', 0],
])

// Accept a single enum case or raw value. A record with multiple cases
// must never let property order select the shortest archive interval.
export function archiveHours(raw: unknown, depth = 0): number | undefined {
  if (typeof raw === 'string') return hours.get(raw)
  if (typeof raw === 'number' && [0, 0.5, 1, 6, 12, 24, 168, 720].includes(raw)) return raw
  const entries = Object.entries(dict(raw))
  if (entries.length !== 1 || depth > 3) return
  const [key, value] = entries[0]
  if (key === 'rawValue' || key === '_0') return archiveHours(value, depth + 1)
  if (value && typeof value === 'object' && !Array.isArray(value) && !Object.keys(value).length)
    return hours.get(key)
  return undefined
}

// Distinguish an absent value (inherit) from an unreadable one. Only
// apply a timer if all records at this level agree on the same duration.
export type ArchiveInterval = number | 'unknown'
export function savedInterval(raw: unknown, previous?: ArchiveInterval): ArchiveInterval | undefined {
  if (raw == null) return previous
  const value = archiveHours(raw)
  return value !== undefined && (previous === undefined || value === previous) ? value : 'unknown'
}

export function profileInfo(root: Dict) {
  const result = new Map<string, { name?: string; hours?: ArchiveInterval; icon?: string }>()
  function append(raw: unknown, key?: unknown) {
    const value = dict(unwrap(raw))
    const owner = savedOwner(value)
    if (owner === null) return
    const directory = owner ?? savedDirectory(value.id ?? key ?? value)
    if (!directory) return
    const previous = result.get(directory)
    let interval = previous?.hours
    for (const raw of [
      value.autoArchiveTimeThreshold,
      value.autoArchiveThreshold,
      value.archiveThreshold,
      value.archiveTiming,
      value.autoArchiveAfter,
    ])
      interval = savedInterval(raw, interval)
    const icon = label(value.emoji ?? dict(value.icon).emoji, 16)
    result.set(directory, {
      name: label(value.name ?? value.title, 80) || previous?.name,
      hours: interval,
      icon: icon || previous?.icon,
    })
  }
  for (const source of [root.profiles, root.profileData, root.profilesByID]) {
    if (
      Array.isArray(source) &&
      source.every((x) => {
        const v = dict(x)
        return v.id || v.name || v.profileID || v.profile
      })
    )
      source.forEach((x) => append(x))
    else for (const [key, value] of pairs(source)) append(value, key)
  }
  return result
}

// Order only Profiles that the scan already identified. Display names can
// repeat, and neither preference is a source of paths or data ownership.
export function orderedProfiles<T extends { directory: string }>(
  found: T[],
  saved: unknown,
  localState: Dict,
) {
  if (found.length < 2) return found
  const byName = new Map(found.map((item) => [item.directory, item]))
  function sequence(keys: unknown, arc: boolean) {
    if (!Array.isArray(keys) || keys.length !== found.length) return
    const ordered = new Set<T>()
    for (const key of keys) {
      if (!arc && typeof key !== 'string') return
      const name = savedDirectory(key)
      const entry = name && byName.get(name)
      if (!entry || ordered.has(entry)) return
      ordered.add(entry)
    }
    return [...ordered]
  }
  return (
    sequence(unboxProfile(saved), true) ??
    sequence(dict(localState.profile).profiles_order, false) ??
    found
  )
}

export function localProfiles(files: SourceFolder, localState: Dict) {
  const cache = dict(dict(localState.profile).info_cache)
  const names = new Map<string, string>()
  for (const [key, row] of Object.entries(cache)) {
    if (directoryName(key)) names.set(key, label(dict(row).name, 80) || key)
  }
  const dirs = files.optional('User Data', () => files.directories(['User Data'])) ?? []
  const userProfiles = dirs.filter(
    (dir) => directoryName(dir) && (/^Profile \d+$/.test(dir) || dir === 'Default' || names.has(dir)),
  )
  for (const dir of userProfiles) {
    if (!names.has(dir)) names.set(dir, dir)
  }
  return names
}

// Older Chromium profiles recorded a state and a bitmask. Current
// installations can omit both and store a list of disable reasons.
function activeExtensionRow(row: Dict) {
  const reasons = row.disable_reasons
  return (
    (row.state === undefined || row.state === 1) &&
    (reasons === undefined || reasons === 0 || (Array.isArray(reasons) && reasons.length === 0))
  )
}

// Chromium keeps current safety findings separately from disable reasons.
// An acknowledged finding alone isn't evidence of a current warning.
// extensions/browser/blocklist_extension_prefs.cc
function extensionWarning(row: Dict) {
  return [
    row.blacklist_state,
    row.omaha_blocklist_state,
    row.extension_telemetry_service_blocklist_state,
  ].some((value) => value !== undefined && value !== 0)
}

// Retain the identity and order for the installation checklist. A source
// manifest, extension path, service worker, storage or permission is never
// installed. A fresh signed store package must be reviewed separately.
function extensions(files: SourceFolder, directory: string, prefs: Dict, secure: Dict, locale?: string) {
  const inputs = [prefs, secure].map((data) => dict(data.extensions))
  const settings = inputs.map((data) => dict(data.settings))
  const ids = new Set(settings.flatMap(Object.keys))
  const removed = new Set(inputs.flatMap((data) => list(data.external_uninstalls)))
  const pins = list(inputs[0].pinned_extensions ?? inputs[1].pinned_extensions)
  const order = new Map(
    pins.filter((x) => typeof x === 'string' && storeID.test(x)).map((id, i) => [id, i]),
  )
  // Chromium's NotifierStateTracker keeps this list separately from
  // extension settings. A mute can only apply to an ID we actually list.
  const muted = new Set(
    [prefs, secure].flatMap((data) => list(dict(data.message_center).disabled_extension_ids)),
  )
  // Chromium records both an extension's on-click / specific-sites mode
  // and a separate Profile-wide exclusion list. Remember only that a
  // restriction exists and its kind. Never copy site lists or runtime grants.
  const restricted = inputs.some((data) => list(dict(data.user_permissions).restricted_sites).length > 0)
  const result: SwitchExtension[] = []
  let jsonFormatter: ReturnType<typeof readFormatter>
  const pages = new Map<string, string | undefined>()
  for (const id of ids) {
    if (!storeID.test(id) || removed.has(id)) continue
    // Preferences and Secure Preferences may each hold part of an entry.
    // Prefer protected metadata, but respect restrictions in either file.
    // Do not blend manifests across versions.
    const rows = settings.map((table) => dict(table[id]))
    const installedByDefault = rows.some((r) => r.was_installed_by_default === true)
    if (installedByDefault && id !== formatterID) continue
    if (
      rows.some((r) => r.state === 2 || r.location === 5 || r.location === 10 || dict(r.manifest).theme)
    )
      continue
    const row = { ...rows[0], ...rows[1] }
    const manifest = dict(row.manifest)
    if (!row.path && !manifest.name) continue
    const withheld = rows.some((r) => r.withholding_permissions === true)
    const limitedSites = restricted || withheld
    // A runtime grant alone need not mean that Chromium withheld general
    // access. Inspect only the presence of host lists once withholding is on.
    const siteLimits: ArcSiteLimits = {}
    if (withheld) {
      const specific = rows.some((r) => {
        const hosts = dict(r.runtime_granted_permissions)
        return list(hosts.explicit_host).length > 0 || list(hosts.scriptable_host).length > 0
      })
      siteLimits.extension = specific ? 'specific' : 'click'
    }
    if (restricted) siteLimits.profile = true
    const safetyWarning = rows.some(extensionWarning)
    const enabled = !safetyWarning && rows.every(activeExtensionRow)
    const store =
      !safetyWarning &&
      (row.location === 1 || row.from_webstore === true) &&
      !rows.some((r) => r.location === 4 || r.location === 8) &&
      (row.from_webstore === true ||
        manifest.update_url === 'https://clients2.google.com/service/update2/crx')
    // Arc could install the formatter automatically. That setting is
    // useful even when there is no extension to list for reinstallation.
    if (id === formatterID && store && !limitedSites)
      jsonFormatter = readFormatter(files, directory, enabled)
    if (installedByDefault) continue
    const version = label(manifest.version, 40)
    const name = savedExtensionTitle(files, directory, id, manifest, version, row.path)
    // Keep an in-memory path for comparison, never a launch address.
    const options = dict(manifest.options_ui).page ?? manifest.options_page
    pages.set(id, panelURL(id, options)?.pathname)
    // Chromium stores the action preference on the extension entry, not
    // inside its private storage. A newly installed copy must still
    // declare sidePanel and be enabled to use the preference.
    result.push({
      id,
      name,
      version,
      enabled,
      pinned: order.has(id),
      store,
      ...(row.open_side_panel_on_icon_click === true && { openPanel: true }),
      ...(muted.has(id) && { notificationsOff: true }),
      ...(safetyWarning && { safetyWarning: true }),
      ...(limitedSites && { limitedSites, siteLimits }),
      // Record only the presence of the offer. An approval always comes
      // from the freshly installed package, never from this manifest.
      ...(searchOverride(manifest, locale) && { offeredSearch: true }),
      ...(requestsNativeMessaging(manifest) && { nativeMessaging: true }),
    })
    if (result.length >= 256) {
      files.problem(directory + ' · Only the first 256 extensions were listed.')
      break
    }
  }
  const listByPin = result.sort((a, b) => (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity))
  return { list: listByPin, extensionPages: pages, jsonFormatter }
}

function commandTarget(id: string, command: string) {
  if (!command || command !== label(command, 160)) return
  if (['_execute_action', '_execute_browser_action', '_execute_page_action'].includes(command)) return id
  if (command.startsWith('_')) return
  return id + ':' + command
}

// Chromium CommandService stores bindings as mac:<accelerator>. Transfer
// only browser-local bindings for extensions listed in this Profile.
// chrome/browser/extensions/commands/command_service.cc
function extensionBindings(list: SwitchExtension[], preferences: Dict, secure: Dict) {
  const known = new Set(list.map((item) => item.id))
  const shortcuts: Record<string, string> = {}
  const used = new Set<string>()
  const bound = new Set<string>()
  const global = new Map<string, string | null>()
  const normal = dict(preferences.extensions)
  const protectedPrefs = dict(secure.extensions)
  const entries = {
    ...dict(normal.commands),
    ...dict(protectedPrefs.commands),
  }
  for (const [key, entry] of Object.entries(entries)) {
    if (!key.startsWith('mac:')) continue
    const row = dict(entry)
    const id = string(row.extension)
    if (!known.has(id)) continue
    const target = commandTarget(id, string(row.command_name))
    if (!target) continue
    // An unsupported, conflicting or global binding is not evidence that
    // the user cleared a key. Never claim a global shortcut during a switch.
    bound.add(target)
    const stroke = extensionStroke(key.slice(4), true)
    if (row.global === true && target !== id && global.size < 1024) {
      // Only a named command can be enabled outside the browser. Do not
      // choose between conflicting saved shortcuts for the same command.
      global.set(target, global.has(target) ? null : (stroke ?? null))
    }
    if (row.global !== false || used.size >= 1024) continue
    if (
      !stroke ||
      !validExtensionStroke(stroke, true) ||
      used.has(stroke) ||
      Object.hasOwn(shortcuts, target)
    )
      continue
    shortcuts[target] = stroke
    used.add(stroke)
  }

  // Removing a key deletes its active binding but keeps the original
  // suggestion and was_assigned under settings[extension].commands.
  // Empty suggestions also carry this flag, even on a fresh install.
  let room = 1024 - used.size
  for (const id of known) {
    if (!room) break
    const saved = {
      ...dict(dict(dict(normal.settings)[id]).commands),
      ...dict(dict(dict(protectedPrefs.settings)[id]).commands),
    }
    for (const [command, value] of Object.entries(saved)) {
      if (!room) break
      const target = commandTarget(id, command)
      if (!target || bound.has(target) || Object.hasOwn(shortcuts, target)) continue
      const old = dict(value)
      if (old.was_assigned !== true || !extensionStroke(old.suggested_key, true)) continue
      shortcuts[target] = ''
      room--
    }
  }
  const globalKeyHints: Record<string, string> = {}
  for (const [target, key] of global) {
    if (!room) break
    if (!key || !validExtensionStroke(key, true) || used.has(key) || Object.hasOwn(shortcuts, target))
      continue
    globalKeyHints[target] = key
    used.add(key)
    room--
  }
  return { extensionKeys: shortcuts, globalKeyHints }
}
function zoomLevel(raw: unknown) {
  const level = dict(raw).zoom_level ?? raw
  if (typeof level !== 'number' || !Number.isFinite(level) || level < -8 || level > 9) return
  const factor = Math.max(0.25, Math.min(5, Math.pow(1.2, level)))
  // Chromium saves log-base-1.2 levels. Avoid quantizing a third or two
  // thirds to the rounded text shown on a zoom button.
  return zoomSteps.find((n) => Math.abs(n - factor) < 0.00001) ?? factor
}

function importedZoom(partition: Dict, profile: Dict) {
  // A modern partition map can deliberately be empty after a reset.
  // Never bring old Profile values back on top of it.
  if (
    !Object.hasOwn(partition, 'default_zoom_level') &&
    !Object.hasOwn(partition, 'per_host_zoom_levels')
  ) {
    return { base: zoomLevel(profile.default_zoom_level), levels: dict(profile.per_host_zoom_levels) }
  }
  const raw = partition.default_zoom_level
  const defaults = dict(raw)
  const hosts = dict(partition.per_host_zoom_levels)
  // Chromium uses 'x' + the hex-encoded relative path. The browser
  // Profile has an empty path. A named storage partition belongs to an
  // embedded app, even if it is the only one with a saved preference.
  // Accept a single unambiguous older key shared by both dictionaries.
  const keys = new Set([...Object.keys(defaults), ...Object.keys(hosts)])
  const first = keys.values().next().value
  const key = keys.size === 1 && first && !first.startsWith('x') ? first : 'x'
  return { base: zoomLevel(typeof raw === 'number' ? raw : defaults[key]), levels: dict(hosts[key]) }
}
export function validHost(value: unknown) {
  const host = string(value)
  return host.length <= 253 && host === webURL('https://' + host)?.hostname && !host.includes('*')
    ? host
    : undefined
}
// Only accept complete language codes from Chromium's preferences. The
// DOM detector is deliberately more forgiving of author-written markup.
function modelCode(raw: unknown) {
  const language = string(raw)
  if (/^zh[-_]han[st]$/i.test(language)) return languageCode(language)
  return languageCode(languageOrder([language])[0])
}
type LanguageChoices = Map<string, 'always' | 'never'>
// The Mac preference describes a source language, unlike Chromium's
// explicit source/destination pair. Do not infer a choice from a Boolean,
// an integer or an unknown enum case.
export function arcLanguageChoices(raw: unknown) {
  const values: LanguageChoices = new Map()
  const records = unwrap(raw)
  if (Array.isArray(records) && records.length % 2) return values
  for (const [key, value] of pairs(records).slice(0, 512)) {
    const source = modelCode(unwrap(key))
    const choice = unwrap(value)
    if (!source || values.get(source) === 'never') continue
    if (choice === 'never' || choice === 'always') values.set(source, choice)
    else {
      const fields = Object.entries(dict(choice))
      if (fields.length !== 1) continue
      const [name, content] = fields[0]
      if (
        (name === 'always' || name === 'never') &&
        content !== null &&
        typeof content === 'object' &&
        !Array.isArray(content) &&
        !Object.keys(content).length
      )
        values.set(source, name)
    }
  }
  return values
}
function translationPreferences(prefs: Dict, selected?: LanguageChoices) {
  const rules: TranslationRules = {}
  if (dict(prefs.translate).enabled === false) rules.disabled = true
  const to = modelCode(prefs.translate_recent_target)
  if (to) rules.target = to
  const blocked = new Set<string>()
  for (const raw of list(prefs.translate_blocked_languages).slice(0, 512)) {
    const code = modelCode(raw)
    if (code) blocked.add(code)
  }
  for (const [source, choice] of selected ?? []) if (choice === 'never') blocked.add(source)
  if (blocked.size) rules.never = [...blocked]
  const exceptions = prefs.translate_site_blocklist_with_time
  const sites = new Set<string>()
  for (const raw of (exceptions === undefined
    ? list(prefs.translate_site_blocklist)
    : Object.keys(dict(exceptions))
  ).slice(0, 2000)) {
    const host = validHost(string(raw).toLowerCase())
    if (host) sites.add(host)
  }
  if (sites.size) rules.sites = [...sites]
  // These rules can start model downloads. Retain the requested pairs,
  // but leave each off until the owner enables it in this Profile.
  const ambiguous = new Set<string>()
  const pairs: Record<string, string> = {}
  for (const [source, destination] of Object.entries(dict(prefs.translate_allowlists)).slice(0, 512)) {
    const from = modelCode(source),
      target = modelCode(destination)
    if (!from || !target || from === target || blocked.has(from) || ambiguous.has(from)) continue
    if (pairs[from] && pairs[from] !== target) {
      delete pairs[from]
      ambiguous.add(from)
    } else pairs[from] = target
  }
  // A Profile-specific pair takes precedence. An empty destination follows
  // the Profile's target, including after a later change in Languages.
  for (const [source, choice] of selected ?? [])
    if (choice === 'always' && !blocked.has(source) && !ambiguous.has(source)) pairs[source] ??= ''
  if (Object.keys(pairs).length) rules.suggestions = pairs
  if (Object.keys(rules).length) return rules
  return undefined
}

// A backup may refer to another Mac, a network mount or a privileged
// location. Keep just a display hint. The native picker supplies the path.
function downloadFolderName(raw: unknown, includeStandard = false) {
  if (typeof raw !== 'string' || raw.length > 4096) return
  const path = raw.replace(/\/+$/, '')
  const home = path.match(/^(?:\/Users\/[^/]+|~)\/(.+)$/)
  const relative = home?.[1] ?? path.match(/^\/Volumes\/[^/]+\/(.+)$/)?.[1]
  if (!relative || (!includeStandard && home && /^downloads$/i.test(relative))) return
  const parts = path.split('/').slice(1)
  return parts.every((part) => directoryName(part) && !/\.app$/i.test(part)) ? parts.at(-1) : undefined
}

// Only remember the kind of restrictions. A source folder cannot
// enable a process-wide preference or supply origins for the receipt.
function reviewCookies(profile: Dict): SwitchCookieReview | undefined {
  const blocked = profile.cookie_controls_mode === 1
  const setting = dict(profile.default_content_setting_values).cookies
  const sites = dict(dict(dict(profile.content_settings).exceptions).cookies)
  const rules =
    setting === 2 ||
    setting === 4 ||
    Object.values(sites).some((value) => {
      const choice = dict(value).setting
      return choice === 1 || choice === 2 || choice === 4
    })
  if (blocked) return rules ? 'both' : 'third-party'
  return rules ? 'rules' : undefined
}

// Chromium serializes opaque SkColors as signed integers in Local State.
function avatarColor(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < -0x1000000 || value >= 0) return
  return '#' + (value >>> 0).toString(16).slice(2)
}

function savedProfileColor(theme: Dict, cache: Dict): ProfileColor | undefined {
  const current = ['user_color2', 'color_variant2', 'is_grayscale2'].some((key) =>
    Object.hasOwn(theme, key),
  )
  const gray = current ? theme.is_grayscale2 : theme.is_grayscale
  if (gray === true) return 'gray'
  if (gray !== undefined && gray !== false) return
  const raw = current ? theme.user_color2 : theme.user_color
  const variant = current ? theme.color_variant2 : theme.color_variant
  if (raw === 0) return 'default'
  if (raw !== undefined) {
    const hex = avatarColor(raw)
    if (!hex) return
    return profileSeed(
      Number.parseInt(hex.slice(1), 16),
      variant === undefined || variant === 0 ? 1 : variant,
    )
  }
  // Local State doesn't store the variant. Match both portrait colors to
  // avoid turning Cool grey into Blue or Pink into Rose on the next launch.
  const stored = avatarColor(cache.profile_color_seed)
  const fill = avatarColor(cache.default_avatar_fill_color)
  const stroke = avatarColor(cache.default_avatar_stroke_color)
  if (!stored || !fill || !stroke) return
  const seed = Number.parseInt(stored.slice(1), 16)
  const candidates: ProfileColor[] = seed === 0x0b57d0 ? ['default', 'gray'] : []
  for (const variant of [1, 2, 3, 4] as const) candidates.push({ seed, variant })
  return candidates.find((color) =>
    [false, true].some((dark) => {
      const portrait = profilePalette(color, dark)
      return portrait.fill === fill && portrait.stroke === stroke
    }),
  )
}

// Chromium keeps a numeric index in Preferences and a built-in theme
// reference in Local State. No account photo, URL or file path is opened.
function savedAvatar(profile: Dict, cache: Dict) {
  if (
    profile.using_gaia_avatar === true ||
    cache.is_using_gaia_picture === true ||
    cache.use_gaia_picture === true
  )
    return
  if (Object.hasOwn(profile, 'avatar_index'))
    return builtInAvatar(profile.avatar_index) ? profile.avatar_index : undefined
  const stored = cache.avatar_icon
  if (typeof stored !== 'string' || stored.length > 64) return
  const match = /^(?:chrome|arc):\/\/theme\/IDR_PROFILE_AVATAR_(0|[1-9]\d?)$/.exec(stored)
  const id = match && Number(match[1])
  return builtInAvatar(id) ? id : undefined
}

interface ProfileOptions {
  cache?: Dict
  hours?: number
  icon?: string
  languages?: LanguageChoices
  locale?: string
}

export function profilePreferences(prefs: Dict, secure: Dict, arc?: ProfileOptions, developer?: Dict) {
  const changes: Partial<Profile> = {}
  let count = 0
  if (arc?.icon && /\p{Extended_Pictographic}/u.test(arc.icon)) {
    changes.icon = arc.icon
    count++
  } else {
    const avatar = savedAvatar(dict(prefs.profile), arc?.cache ?? {})
    if (avatar !== undefined) {
      changes.avatarIndex = avatar
      const fill = avatarColor(arc?.cache?.default_avatar_fill_color)
      const stroke = avatarColor(arc?.cache?.default_avatar_stroke_color)
      if (fill && stroke) changes.avatarColors = { fill, stroke }
      count++
    }
  }
  const profileColor = savedProfileColor(dict(dict(prefs.browser).theme), arc?.cache ?? {})
  if (profileColor !== undefined) {
    changes.profileColor = profileColor
    count++
  }
  if (arc?.hours !== undefined) {
    changes.archiveHours = arc.hours
    count++
  }
  const provider = dict(
    dict(secure.default_search_provider_data ?? prefs.default_search_provider_data).template_url_data,
  )
  const engine = provider.search_url_post_params
    ? undefined
    : installedEngine(provider.url, provider.prepopulate_id)
  if (engine) {
    changes.engine = engine
    count++
  }
  // Only the user's choices. Do not copy policy exceptions, automatic
  // enrollment, fallback decisions or per-site HTTP history.
  if (prefs.https_only_mode_enabled === true || prefs.https_first_balanced_mode_enabled === true) {
    changes.httpsFirst = prefs.https_only_mode_enabled === true ? 'strict' : 'balanced'
    count++
  }
  if (prefs.https_first_mode_incognito_enabled === true) {
    changes.httpsPrivate = true
    count++
  }
  const automatic = dict(prefs.download).default_directory
  const downloadFolder = downloadFolderName(automatic)
  if (downloadFolder) count++
  const save = dict(prefs.savefile)
  const saveFolder =
    string(save.default_directory).replace(/\/+$/, '') !== string(automatic).replace(/\/+$/, '')
      ? downloadFolderName(save.default_directory, !!downloadFolder)
      : undefined
  const saveFormat = chromiumPageFormat(save.type)
  if (saveFolder) count++
  if (saveFormat) count++
  if (typeof dict(prefs.download).prompt_for_download === 'boolean') {
    changes.askDownload = !!dict(prefs.download).prompt_for_download
    count++
  }
  // A range preference is safe to show again. Never import a request
  // to delete anything or preselect destructive categories from disk.
  const range = timePeriod(dict(dict(prefs.browser).clear_data).time_period)
  if (range) {
    changes.dataTimePeriod = range.id
    count++
  }
  const spelling = dict(prefs.browser).enable_spellchecking
  if (typeof spelling === 'boolean') {
    changes.spellcheck = spelling
    count++
  }
  const a11y = dict(dict(prefs.settings).a11y)
  if (typeof a11y.focus_highlight === 'boolean') {
    changes.focusHighlight = a11y.focus_highlight
    count++
  }
  const caret = dict(a11y.caretbrowsing)
  if (typeof caret.enabled === 'boolean') {
    changes.caretBrowsing = caret.enabled
    count++
  }
  if (typeof caret.show_dialog === 'boolean') {
    changes.skipCaretPrompt = !caret.show_dialog
    count++
  }
  // Chromium's old Wi-Fi-only value (1) now means Standard. Remember the
  // source choice for review, without starting speculative networking.
  const prediction = dict(prefs.net).network_prediction_options
  const preloadPages =
    prediction === 3
      ? ('extended' as const)
      : prediction === 0 || prediction === 1
        ? ('standard' as const)
        : undefined
  if (preloadPages || prediction === 2) {
    changes.preloadPages = 'off'
    count++
  }
  // A Profile-wide setting maps to Electron's per-page preference.
  // Never apply individual URL exceptions to unrelated destinations.
  const rtc = dict(prefs.webrtc)
  if (isRtcPolicy(rtc.ip_handling_policy) && rtc.ip_handling_policy !== 'default') {
    changes.rtcPolicy = rtc.ip_handling_policy
    count++
  }
  if (prefs.enable_referrers === false) {
    changes.referrers = false
    count++
  }
  if (prefs.enable_a_ping === false) {
    changes.hyperlinkAuditing = false
    count++
  }
  if (prefs.enable_do_not_track === true) {
    changes.doNotTrack = true
    count++
  }
  // An eligibility bit may be set after checking the device region. It is
  // not a request from the user. Bring over only the explicit opt-out.
  if (dict(prefs.universal_optout).enabled === true) {
    changes.globalPrivacyControl = true
    count++
  }
  // Match the source Profile’s cleanup switch without bringing over
  // grants or allowing its list of removed permissions to be restored.
  const removeUnused = dict(dict(prefs.safety_hub).unused_site_permissions_revocation).enabled
  if (typeof removeUnused === 'boolean') {
    changes.removeUnusedPermissions = removeUnused
    count++
  }
  const pdf = dict(prefs.plugins).always_open_pdf_externally
  if (typeof pdf === 'boolean') {
    changes.downloadPDFs = pdf
    count++
  }
  // Preserve opt-outs for filling addresses and cards. These are boolean
  // preferences only. Saving new passwords is a different setting in Chromium.
  const autofill = dict(prefs.autofill)
  for (const [key, section] of [
    ['profile_enabled', 'addresses'],
    ['credit_card_enabled', 'cards'],
  ] as const) {
    if ((autofill[key] ?? autofill.enabled) === false) {
      changes.disabledFill ??= []
      changes.disabledFill.push(section)
      count++
    }
  }
  const { blocks, skipped: skippedFillBlocks } = savedFillBlocks(autofill.types_blocked)
  const blockedSites = Object.keys(blocks).length
  if (blockedSites) {
    changes.fillBlocks = blocks
    count += blockedSites
  }
  if (dict(prefs.search).suggest_enabled === false) {
    changes.suggest = false
    count++
  }
  const trigger = dict(prefs.omnibox).keyword_space_triggering_enabled
  if (typeof trigger === 'boolean') {
    changes.siteSearchSpace = trigger
    count++
  }
  const profile = dict(prefs.profile)
  const settings = dict(profile.content_settings)
  for (const key of requestKinds) {
    const mode = readPresentation(
      dict(settings.enable_quiet_permission_ui)[key],
      dict(settings.enable_cpss)[key],
    )
    if (!mode || mode === 'adaptive') continue
    ;(changes.requestPresentation ??= {})[key] = mode
    count++
  }
  const sites: Record<string, SitePreferences> = {}
  let siteCount = 0
  function site(origin: string, create = true) {
    if (!sites[origin]) {
      if (!create || siteCount >= 10000) return
      siteCount++
      sites[origin] = {}
    }
    return sites[origin]
  }
  const custom = dict(prefs.custom_handlers)
  if (custom.enabled === false) {
    changes.blockProtocolHandlers = true
    count++
  }
  // Imported website templates are visible in Settings but never active
  // until the user chooses a default. An explicit block takes precedence.
  let savedHandlers = 0
  for (const key of ['ignored_protocol_handlers', 'registered_protocol_handlers']) {
    const blocked = key === 'ignored_protocol_handlers'
    for (const entry of list(custom[key]).slice(0, 512)) {
      if (savedHandlers >= handlerLimit) break
      const record = dict(entry)
      if (record.app_id || record.extension_id || (!blocked && record.is_confirmed === false)) continue
      const scheme = string(record.protocol)
      const template = string(record.url)
      if (template.length > 8192) continue
      const origin = webURL(template)?.origin
      if (!origin) continue
      const url = handlerTemplate(origin, scheme, template)
      if (!url) continue
      const target = site(origin)
      if (!target || target.handlers?.some((h) => h.scheme === scheme)) continue
      ;(target.handlers ??= []).push(
        blocked ? { scheme, state: 'blocked' } : { scheme, state: 'allowed', url },
      )
      savedHandlers++
    }
  }
  const {
    limits,
    patterns,
    deadlines,
    patternCount,
    skipped: skippedRestrictions,
    preciseLocationBlocked,
    contentRules,
    tooManyRules,
  } = readRestrictions(profile, site)
  if (Object.keys(patterns).length) changes.blockedSitePatterns = patterns
  if (Object.keys(deadlines).length) changes.timedSiteBlocks = deadlines
  const memory = dict(dict(prefs.performance_tuning).tab_discarding)
  // Older Profiles have a list. A present exceptions_with_time dictionary
  // supersedes that list, even if the user has since cleared it. Ignore
  // organization policy and all timestamps.
  const active = activeSites(
    memory.exceptions_with_time === undefined
      ? list(memory.exceptions)
      : Object.keys(dict(memory.exceptions_with_time)),
  )
  if (active.length) {
    changes.activeSites = active
    count += active.length
  }
  // The selected list omits languages added by management policy.
  // Use the effective list only for older Profiles without either key.
  const intl = dict(prefs.intl)
  const encoding = fallbackEncoding(intl.charset_default)
  if (encoding) {
    changes.defaultEncoding = encoding
    count++
  }
  if (prefs.disable_3d_apis === true) {
    changes.disableWebGL = true
    count++
  }
  const order = languageOrder(
    Object.hasOwn(intl, 'selected_languages') || Object.hasOwn(intl, 'forced_languages')
      ? intl.selected_languages
      : intl.accept_languages,
  )
  if (order.length) {
    changes.webLanguages = order
    count++
  }
  const translation = translationPreferences(prefs, arc?.languages)
  if (translation) {
    changes.translation = translation
    count++
  }
  const web = dict(dict(prefs.webkit).webprefs)
  // Chromium applies these renderer preferences separately from the
  // content settings above. Carry over explicit restrictions only.
  if (web.javascript_enabled === false) limits.add('javascript')
  if (web.loads_images_automatically === false) limits.add('images')
  if (typeof web.tabs_to_links === 'boolean') {
    changes.tabsToLinks = web.tabs_to_links
    count++
  }
  // This setting controls regular panels. Chromium's per-service
  // overrides don't apply to extension documents or Reading List.
  const panelRight = dict(prefs.side_panel).is_right_aligned
  if (typeof panelRight === 'boolean') {
    changes.sidePanelRight = panelRight
    count++
  }
  const splitDrag = dict(prefs.browser).split_view_drag_and_drop_enabled
  if (typeof splitDrag === 'boolean') {
    changes.splitViewDragAndDrop = splitDrag
    count++
  }
  const fonts: PageFonts = {}
  for (const [field, key] of [
    ['size', 'default_font_size'],
    ['fixed', 'default_fixed_font_size'],
    ['minimum', 'minimum_font_size'],
  ] as const) {
    const size = fontSize(field, web[key])
    if (size === undefined) continue
    fonts[field] = size
    count++
  }
  // A local script choice must never become the Profile's global
  // default. Only the common-script (Zyyy) key applies everywhere.
  const sourceFonts = dict(web.fonts)
  for (const [key, field] of Object.entries(fontFields)) {
    for (const [script, value] of Object.entries(dict(sourceFonts[key]))) {
      const name = familyName(value)
      if (!name) continue
      if (script === 'Zyyy') (fonts.families ??= {})[field] = name
      else if (fontScript(script)) {
        const scripts = (fonts.scripts ??= {})
        ;(scripts[script] ??= {})[field] = name
      } else continue
      count++
    }
  }
  if (Object.keys(fonts).length) changes.pageFonts = fonts
  const { base, levels } = importedZoom(dict(prefs.partition), profile)
  if (base !== undefined) {
    changes.defaultZoom = base
    count++
  }
  for (const [key, item] of Object.entries(levels)) {
    const host = validHost(key)
    const zoom = zoomLevel(item)
    if (!host || zoom === undefined || zoom === (base ?? 1)) continue
    for (const protocol of ['https://', 'http://']) {
      const entry = site(protocol + host)
      if (entry) entry.zoom = zoom
    }
  }
  if (developer) {
    const hosts = new Map<string, boolean>()
    for (const [k, on] of [
      ['enabledHosts', true],
      ['disabledDefaultHosts', false],
    ] as const) {
      for (const raw of list(developer[k])) {
        const host = validHost(string(raw).trim().toLowerCase())
        if (host && (hosts.size < 10000 || hosts.has(host))) hosts.set(host, on)
      }
    }
    if (hosts.size) {
      changes.developerHosts = Object.fromEntries(hosts)
      count += hosts.size
    }
  }
  if (limits.size) changes.blockedPermissions = [...limits]
  if (siteCount) changes.sites = sites
  return {
    changes,
    count: count + limits.size + siteCount + patternCount,
    skippedRestrictions,
    skippedFillBlocks,
    preciseLocationBlocked,
    contentRules,
    tooManyRules,
    cookieReview: reviewCookies(profile),
    rtcExceptions: list(rtc.ip_handling_url).length > 0,
    preloadPages,
    downloadFolder,
    saveFolder,
    saveFormat,
    defaultSearch: engine ? undefined : customSearch(provider, arc?.locale),
  }
}

export function readProfile(
  files: SourceFolder,
  directory: string,
  arc?: ProfileOptions,
  developer?: Dict,
) {
  const p = files.json(
    ['User Data', directory, 'Preferences'],
    32 * 1024 * 1024,
    directory + ' preferences',
  )
  const s = files.json(
    ['User Data', directory, 'Secure Preferences'],
    32 * 1024 * 1024,
    directory + ' extension list',
  )
  const { list, extensionPages, jsonFormatter } = extensions(files, directory, p, s, arc?.locale)
  // Both are display choices. A present preference, including false,
  // takes precedence over a stale copy in the other file.
  const normal = dict(p.extensions)
  const secure = dict(s.extensions)
  const pin = Object.hasOwn(normal, 'pinned_by_default')
    ? normal.pinned_by_default
    : secure.pinned_by_default
  const ui = dict(normal.ui)
  const tools = Object.hasOwn(ui, 'developer_mode') ? ui.developer_mode : dict(secure.ui).developer_mode
  return {
    ...profilePreferences(p, s, arc, developer),
    engagement: engagementScores(p),
    extensions: list,
    extensionPages,
    jsonFormatter,
    pinNewExtensions: pin === true,
    extensionDeveloperMode: tools === true,
    ...extensionBindings(list, p, s),
    name: label(dict(p.profile).name, 80),
  }
}
