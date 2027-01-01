import type {
  SwitchProfile,
  SwitchProgress,
  SwitchPreview,
  SwitchCounts,
  SwitchCategory,
} from '../../shared/arcSwitch'
import { switchCategories } from '../../shared/arcSwitch'
import { webURL } from '../../shared/urls'
import { webDataFile } from './webData'
import { sidebarRecords, windowSidebar } from '../../shared/arcContainers'
import { savedOwner } from '../../shared/arcProfile'
import { dict, sidebarDetail, string, type Dict } from '../../shared/arcFormat'
import {
  counts,
  fullSidebar,
  bookmarkItemCount,
  isLiveFolder,
  locationWarning,
  parseImport,
  readSidebar,
  type ImportItem,
  type ImportSpace,
  type Plan,
} from '../../shared/transfer'
import { originalSpace, readArcRoutes } from '../../shared/arcRoutes'
import { emptyTheme } from '../../shared/themes'
import { uid, MAX_FAVORITES } from '../../shared/workspace'
import { archiveIcons, archiveDocuments, readArchivedTabs } from '../arcArchive'
import { readBlockLists } from './blockLists'
import {
  preferences,
  preferenceLabels,
  launchPreference,
  localPreferences,
  dnsReview,
  graphicsReview,
} from './preferences'
import { readCommandChoices } from '../commandChoices'
import { historyFailure, readHistorySource } from '../historySource'
import { SourceFolder, SwitchError, MB, label, directoryName, readRegular } from './files'
import { localProfiles, orderedProfiles, profileInfo, readProfile } from './profiles'
import { readLayout, readShortcuts, arcMillis, itemKey, excludedWindows } from './layout'
import { includeDefaultSearch, reviewSearchShortcuts } from './engines'
import { profileTables } from './chromium'
import { readDownloadHints } from './downloadHints'
import { readMembershipCard } from './membership'
import { readDeviceChoices } from './device'
import { readBlankWindows } from './blankWindows'
import { readLittlePages } from './littlePages'
import { calendarPins } from './calendars'
import { livePulls } from './livePulls'
import { boundPages, boundSwitches, readBindings } from './tabBindings'
import { readTabVisits, type PinVisit } from './tabVisits'
import { readingLists } from './readingList'
import { indexArchivedPages, documentLinks } from './documents'
import { readBoosts, readCaptures } from './extras'
import { itemIcons } from './itemIcons'
import { currentSidebar, exportedLinks, savedVersions } from './versions'

export interface Location {
  root: string
  locale?: string
  standard: string
  preferences: string
  boostCache?: boolean
  backupSidebar?: string
  preferredSidebar?: string
  preferredArchive?: string
  preferredWindows?: string
  ticket: string
  setup: boolean
}
export type Progress = (item: Omit<SwitchProgress, 'ticket'>) => void

function readExport(contents: string) {
  const plan = parseImport(contents)
  if (plan.source !== 'Markdown') throw new SwitchError('Choose Arc’s exported Markdown file.')
  return plan
}
function savedExport(path: string) {
  try {
    const bytes = readRegular(path, 24 * MB)
    if (!bytes) throw Error()
    return readExport(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    throw new SwitchError('Choose an Arc Markdown export under 24 MB with at least one web link.')
  }
}
function savedSidebar(path: string) {
  try {
    const bytes = readRegular(path, 96 * MB)
    if (!bytes) throw Error()
    return dict(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
  } catch {
    throw new SwitchError('Choose a readable Arc sidebar JSON backup under 96 MB.')
  }
}
function sidebarInput(
  files: SourceFolder,
  profileNames: ReadonlyMap<string, string>,
  where: Location,
  windows: Dict,
  versions: ReturnType<typeof savedVersions>['sidebars'],
) {
  const { backupSidebar: backup, preferredSidebar: requested } = where
  if (requested && !versions.some((v) => v.name === requested))
    throw new SwitchError(
      'This saved sidebar is no longer available. The previous preview is still selected.',
    )
  const times = new Map<string, number>()
  const folders = new Set<string>()
  const privateSpaces = new Set<string>()
  const changedSpaces = new Map<string, string>()
  const currentOwners = new Map<string, string | null>()
  let checkedCurrent = false
  function locations(container: Dict, current: boolean) {
    for (const space of sidebarRecords(container.spaces)) {
      const id = originalSpace(space.id)
      if (!id) continue
      if (windowSidebar(space)) privateSpaces.add(id)
      if (current) {
        const owner = savedOwner(space)
        currentOwners.set(id, currentOwners.has(id) || owner === null ? null : (owner ?? 'Default'))
      }
    }
  }
  function parse(raw: ReturnType<typeof dict>, currentIcons?: ReturnType<typeof itemIcons>) {
    const container = fullSidebar(dict(raw.sidebar ?? raw))
    if (!container.spaces) return
    locations(container, currentIcons !== undefined)
    const plan = readSidebar(raw, {
      spaceForFavorites: (directory) => profileNames.get(directory),
      // An old sidebar can reuse a current item ID for another page.
      // Keep embedded PNGs, then let the Profile resolve website icons.
      readIcon: currentIcons ?? itemIcons(files),
      excludeWindow: excludedWindows(windows),
    })
    for (const row of sidebarRecords(container.items)) {
      const source = sidebarDetail(dict(row.data))
      const when =
        arcMillis(source.timeLastActiveAt) || arcMillis(row.timeLastActiveAt) || arcMillis(row.createdAt)
      if (when) times.set(itemKey(string(row.id)), when)
      if (isLiveFolder(row)) folders.add(string(row.id))
    }
    return plan
  }
  let sidebarFile: string | undefined
  let little: ReturnType<typeof readLittlePages> | undefined
  let blank: ReturnType<typeof readBlankWindows> | undefined
  let result: Plan | undefined, alternative: Plan | undefined
  if (backup) {
    if (/\.(?:md|markdown)$/i.test(backup)) alternative = savedExport(backup)
    else {
      const saved = savedSidebar(backup)
      result = files.optional('Arc sidebar', () => parse(saved))
      if (!result)
        throw new SwitchError(
          'That backup has no readable Arc sidebar. Choose a different JSON file or Arc’s Markdown export.',
        )
    }
  } else {
    if (!requested || requested === currentSidebar) {
      const raw = files.json([currentSidebar], 96 * MB)
      checkedCurrent = true
      const sidebarIcon = itemIcons(files, 'SidebarItemsFaviconCache')
      result = files.optional('Arc sidebar', () => parse(raw, sidebarIcon))
      if (result) {
        sidebarFile = currentSidebar
        // Pair only current records. Backups and exports can reuse an
        // identifier that now refers to a different Profile or page.
        blank = files.optional('Blank Windows', () =>
          readBlankWindows(dict(raw.sidebar ?? raw), windows, sidebarIcon),
        )
        little = files.optional('Little Arc pages', () =>
          readLittlePages(dict(raw.sidebar ?? raw), windows, sidebarIcon),
        )
      }
    }
    // A readable current sidebar wins even when a dated copy has more
    // tabs. Limit automatic fallback so a directory full of broken
    // snapshots cannot use up the budget for other Profile data.
    if (!result && requested !== currentSidebar && requested !== exportedLinks) {
      let budget = 96 * MB
      const candidates = versions.filter(
        (v) => v.kind === 'dated' && (!requested || v.name === requested),
      )
      for (const saved of candidates.slice(0, 5)) {
        const candidate = files.optional('Sidebar from ' + saved.date, () => {
          const bytes = files.bytes([saved.name], budget)
          if (!bytes) return
          budget -= bytes.length
          const plan = parse(dict(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))))
          if (!plan) throw new SwitchError('No readable Spaces.')
          return plan
        })
        if (candidate) {
          result = candidate
          sidebarFile = saved.name
          break
        }
      }
    }
    if (!result && (!requested || requested === exportedLinks)) {
      alternative = files.optional('Arc Markdown', () => {
        const contents = files.text([exportedLinks], 24 * MB)
        return contents ? readExport(contents) : undefined
      })
      if (alternative) sidebarFile = exportedLinks
    }
    if (requested && sidebarFile !== requested)
      throw new SwitchError('Couldn’t read this saved sidebar. The previous preview is still selected.')
  }
  const plan: Plan = result || alternative || { source: 'Arc sidebar', spaces: [], skipped: 0 }
  // The Archive, routing and window files describe current Spaces. A
  // backup can predate a move between Profiles. Compare the identifiers
  // before making any of these links, without importing live titles or tabs.
  if (!checkedCurrent) {
    const raw = files.json([currentSidebar], 96 * MB)
    locations(fullSidebar(dict(raw.sidebar ?? raw)), true)
  }
  if (sidebarFile !== currentSidebar && plan.source === 'Arc sidebar') {
    for (const space of plan.spaces) {
      const id = space.arcSpaceId
      if (!id) continue
      const changed = currentOwners.has(id) && currentOwners.get(id) !== (space.profile || 'Default')
      if (!changed && !privateSpaces.has(id)) continue
      // Keep just the already-visible label for the manual Archive menu.
      if (space.name) changedSpaces.set(id, space.name)
      delete space.arcSpaceId
      files.problem(
        'A saved Space has a different Profile or an unclear location in the current sidebar. Review Archive destinations. Current link rules for that Space will be left out.',
      )
    }
  }
  if (plan.unmatchedProfiles)
    files.problem(
      plan.recoverable?.length
        ? 'Some Profile identifiers were invalid or inconsistent. Affected Spaces can only be recovered in separate Profiles. Unmatched Favorites were left out.'
        : 'Some Profile identifiers were invalid or inconsistent. Their Favorites were left out.',
    )
  if (plan.recoveryLimited)
    files.problem(
      'Some Spaces or links with an unknown Profile exceeded the sidebar limits of 500 Spaces and 30,000 links. Spaces with known Profiles were given priority.',
    )
  if (plan.conflictingLocations) files.problem(locationWarning)
  if (plan.skipped)
    files.problem(
      plan.skipped +
        (plan.skipped === 1 ? ' sidebar entry was skipped.' : ' sidebar entries were skipped.'),
    )
  if (plan.expandedShares)
    files.problem(
      'Shared collections too large for a preview will appear as local folders (' +
        plan.expandedShares +
        ').',
    )
  if (folders.size)
    files.problem(
      folders.size +
        (folders.size === 1 ? ' Live Folder keeps its links.' : ' Live Folders keep their links.') +
        ' Review the public search before resuming GitHub updates.',
    )
  if (alternative)
    files.problem('The Markdown export does not record Profiles, window layout or theme colors.')
  if (!result && !alternative)
    files.problem(
      'No readable sidebar. Only Profile data can be recovered. Try a separate sidebar backup to recover saved Spaces.',
    )
  const sidebarSource: SwitchPreview['sidebarSource'] = alternative
    ? 'markdown'
    : backup
      ? 'backup'
      : result
        ? sidebarFile !== currentSidebar
          ? 'dated'
          : undefined
        : 'missing'
  return {
    plan,
    privateSpaces,
    changedSpaces,
    times,
    little,
    blank,
    sidebarSource,
    sidebarFile,
    versions:
      versions.length > 1 ||
      sidebarSource === 'dated' ||
      (sidebarSource === 'missing' && versions.some((v) => v.kind === 'dated'))
        ? versions
        : undefined,
  }
}

function pagesOf(items: ImportItem[], dest: Set<string>, icons?: Set<string>) {
  for (const item of items) {
    if (item.type === 'group') pagesOf(item.children, dest, icons)
    else
      for (const page of item.pages) {
        dest.add(page.url)
        if (page.favicon) icons?.add(page.url)
      }
  }
}

function profileBookmarks(
  files: SourceFolder,
  directory: string,
): {
  bookmarks?: ImportSpace
  bookmarkBackup?: SwitchProfile['bookmarkBackup']
} {
  const read = (file: 'Bookmarks' | 'Bookmarks.bak') => {
    const text = files.text(['User Data', directory, file], 48 * MB)
    if (text === undefined) return 'missing'
    const { roots } = dict(JSON.parse(text))
    if (!roots || typeof roots !== 'object') throw new SwitchError('Unrecognized bookmark format.')
    // An empty tree is a valid current choice, even if a previous tree
    // remains on disk. Never merge deleted links into a live collection.
    if (
      !Object.values(roots).some((r) => {
        const { children } = dict(r)
        return Array.isArray(children) && children.length
      })
    )
      return 'empty'
    const plan = parseImport(text)
    if (plan.source !== 'Bookmarks') throw new SwitchError('Unrecognized bookmark format.')
    if (plan.skipped)
      files.problem(directory + ' · ' + plan.skipped + ' unsupported bookmark addresses were skipped.')
    return plan.spaces[0]
  }
  const current = files.optional(directory + ' bookmarks', () => read('Bookmarks'))
  if (current === 'empty') return {}
  if (current && current !== 'missing') return { bookmarks: current }
  // Keep the older snapshot in this worker for an explicit, per-Profile
  // recovery. The review receives only the reason and the item count.
  const backup = files.optional(directory + ' Bookmarks.bak', () => read('Bookmarks.bak'))
  return backup && typeof backup === 'object'
    ? { bookmarks: backup, bookmarkBackup: current === 'missing' ? 'missing' : 'unreadable' }
    : {}
}
function archiveInput(files: SourceFolder, privateSpaces: Set<string>, backup?: string) {
  function read() {
    const raw = backup
      ? files.text([backup], 96 * MB)
      : (files.text(['StorableArchiveItems.json'], 96 * MB) ??
        files.text(['StorableArchive.json'], 96 * MB))
    if (raw === undefined) {
      if (backup) throw new SwitchError('The selected Archive file has moved.')
      return
    }
    // Parse the ordered archive only once. An empty Archive is a valid choice.
    const archiveFile = dict(JSON.parse(raw))
    const { items } = archiveFile
    if (Array.isArray(items) && !items.length) return
    if (items === dict(items) && !Object.keys(items).length) return
    return readArchivedTabs(
      archiveFile,
      Date.now(),
      itemIcons(files, backup ? undefined : 'ArchiveItemsFaviconCache'),
      true,
      privateSpaces,
    )
  }
  if (!backup) return files.optional('Archived tabs', read)
  // Updating the selection is transactional. A broken or missing backup
  // must not replace the previous scan with a partially empty preview.
  try {
    return read()
  } catch {
    throw new SwitchError('Couldn’t read this Archive backup. The previous preview is still selected.')
  }
}

function spaceSummary(space: ImportSpace) {
  const { folders, splits } = counts({ ...space, favorites: [] })
  return {
    id: uid(),
    name: label(space.name) || 'Untitled',
    icon: space.icon,
    theme: space.theme,
    pins: space.pinned.length,
    folders,
    splits,
    today: space.today.length,
  }
}

export function readSource(where: Location, progress: Progress = () => {}) {
  const { root, setup, ticket } = where
  const files = new SourceFolder(root)
  progress({ stage: 'checking', label: 'Looking for Arc data', step: 0, total: 1 })
  const localState = files.json(['User Data', 'Local State'])
  const names = localProfiles(files, localState)
  const profileCache = dict(dict(localState.profile).info_cache)
  const arc = profileInfo(files.json(['StorableProfiles.json']))
  const available = new Map<string, string>()
  for (const directory of new Set([...names.keys(), ...arc.keys()]))
    if (files.optional('Profile ' + directory, () => files.knownProfile(directory)))
      available.set(directory, arc.get(directory)?.name || names.get(directory) || directory)
  const windowSource = files.json(['StorableWindows.json'])
  const { sidebars, archives, windows } = savedVersions(files, !!where.backupSidebar)
  const windowBackup = windows.find((v) => v.name === where.preferredWindows)
  if (where.preferredWindows !== undefined && !windowBackup)
    throw new SwitchError(
      'This window backup is no longer available. The previous preview is still selected.',
    )
  const archiveBackup = archives.find((v) => v.name === where.preferredArchive)
  if (where.preferredArchive !== undefined && !archiveBackup)
    throw new SwitchError(
      'This Archive backup is no longer available. The previous preview is still selected.',
    )
  const {
    plan,
    privateSpaces,
    changedSpaces,
    times,
    little,
    blank,
    sidebarSource,
    sidebarFile,
    versions,
  } = sidebarInput(files, available, where, windowSource, sidebars)
  const prefs = preferences(files, where)
  const device = readDeviceChoices(files, prefs)
  const card = readMembershipCard(files)
  const downloadHints = readDownloadHints(files.json(['StorableDownloadMetadata.json'], 8 * MB))
  const settings = { ...localPreferences(localState), ...prefs.settings, ...launchPreference(files) }
  const developerFile = 'StorableDeveloperModeState.json'
  const developer = files.optional(developerFile, () =>
    // Only fall back when the newer file is absent. A reset, unreadable
    // file or deliberately empty list must not revive obsolete settings.
    files.path([developerFile]) ? files.json([developerFile]) : { enabledHosts: prefs.developerHosts },
  )
  // Privacy decisions, Little Arc and history bindings always use the
  // current file. A layout selection is not a second source of tabs.
  const currentLayout = readLayout(windowSource)
  const layout = windowBackup
    ? readLayout(files.json([windowBackup.name]), {
        excluded: excludedWindows(windowSource),
        spaces: new Set(plan.spaces.flatMap((s) => (s.arcSpaceId ? [s.arcSpaceId] : []))),
      })
    : currentLayout
  if (windowBackup && !layout.count)
    throw new SwitchError(
      'No matching regular window layout in this backup. The previous preview is still selected.',
    )
  // A dated recovery or export can refer to an older generation of the same item.
  const temporary = new Map(little)
  for (const [directory, windows] of blank ?? []) {
    const pages = windows.flatMap((w) => w.tabs.flatMap((tab) => tab.pages))
    temporary.set(directory, [...(little?.get(directory) ?? []), ...pages])
  }
  const bindings =
    sidebarSource || (!currentLayout.windows.length && !temporary.size)
      ? undefined
      : readBindings(
          files.json(['StorableSessionRestorationData.json'], 16 * MB),
          currentLayout.windows,
          temporary,
        )
  if (layout.count > 20)
    files.problem(
      'Only the first 20 regular window layouts are supported. All Spaces will still be included.',
    )
  const keys = readShortcuts(files.json(['StorableKeyBindings.json']))
  const shortcutRemovals = Object.values(keys.shortcuts).filter((value) => value === '').length
  if (keys.skipped)
    files.problem(
      keys.skipped === 1
        ? '1 custom keyboard shortcut was invalid, conflicting or unsupported.'
        : keys.skipped + ' custom keyboard shortcuts were invalid, conflicting or unsupported.',
    )
  const archive = archiveInput(files, privateSpaces, archiveBackup?.name)
  if (archive?.skipped)
    files.problem(
      archive.skipped === 1
        ? '1 archive entry could not be transferred.'
        : archive.skipped + ' archive entries could not be transferred.',
    )
  const routes = files.optional('Air Traffic Control', () => {
    const raw = files.text(['StorableLinkRouting.json'])
    return raw === undefined ? undefined : readArcRoutes(dict(JSON.parse(raw)))
  })
  if (routes?.skipped)
    files.problem(routes.skipped + ' unsupported link destinations or rules were skipped.')
  const commands = files.optional('Command Bar', () => {
    const body = files.text(['StorableCommandBarAdditionalRanking.json'], 64 * MB)
    return body === undefined
      ? undefined
      : readCommandChoices(body, Date.now(), { switches: !sidebarSource, actions: true })
  })
  if (commands?.skipped)
    files.problem(commands.skipped + ' Command Bar entries were duplicates or unsupported.')
  const groups = new Map<string, ImportSpace[]>()
  const detached =
    plan.source === 'Markdown' ? plan.spaces.map((s) => ({ ...s, theme: emptyTheme })) : []
  const order = detached.length ? [] : [...plan.spaces]
  for (const space of order) {
    const key = space.profile || 'Default'
    if (!directoryName(key))
      throw new SwitchError(
        'A Space references an invalid Profile directory. Use the individual sidebar importer to recover its links.',
      )
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(space)
  }
  for (const key of available.keys()) if (!groups.has(key)) groups.set(key, [])
  if (!groups.size && detached.length) groups.set('Default', [])
  if (!groups.size && !plan.recoverable?.length)
    throw new SwitchError(
      'No Arc Profiles or Spaces were found. Choose the Arc folder containing StorableSidebar.json or User Data.',
    )
  if (groups.size > 100)
    throw new SwitchError('More than 100 Profiles were found. Choose a smaller copy of the Arc folder.')
  const calendars = sidebarSource ? undefined : calendarPins(groups, prefs.calendars)
  const ids = new Map([...groups.keys()].map((directory) => [directory, uid()]))
  const { boosts, sharedBoosts, boostScripts, boostCSS } = readBoosts(
    files,
    ids,
    where.boostCache ? where.standard : undefined,
  )
  const captures = readCaptures(files, ids)
  const pulls = sidebarSource
    ? undefined
    : files.optional('GitHub Live Folders', () => livePulls(files, groups))
  if (archiveBackup && archive) {
    // A Space identifier is a hint, never permission to join two snapshots.
    // Require a destination for every group, even in a single-Profile switch.
    // In particular, do not resolve a historical Note, folder or bookmark
    // against the current Profile's files by matching its number.
    const names = new Map(order.map((space) => [space.arcSpaceId, space.name]))
    for (const source of archive.sources) {
      if (!source.original) continue
      const hint = names.get(source.original) ?? changedSpaces.get(source.original)
      if (hint) source.name += ' · ' + hint
      delete source.original
    }
  }
  const archived = indexArchivedPages(archive, order)
  let archiveIconBudget = 8 * MB
  let step = 0
  const articles = readingLists(files)
  const found = [...groups].map(([directory, spaces]) => {
    const id = ids.get(directory)!
    progress({ stage: 'scanning', label: directory, step: step++, total: groups.size })
    const original = arc.get(directory)
    const interval = prefs.hours.get(directory) ?? original?.hours ?? prefs.globalHours
    if (interval === 'unknown')
      files.problem(
        directory +
          ' · Arc’s Auto-Archive interval is unclear. Copying Profile preferences will set it to Never. Review it in Settings → Profiles.',
      )
    const hours = interval === 'unknown' ? 0 : interval
    const profile = readProfile(
      files,
      directory,
      {
        ...original,
        hours,
        languages: prefs.languages,
        locale: where.locale,
        cache: dict(profileCache[directory]),
      },
      developer,
    )
    if (profile.tooManyRules)
      files.problem(
        directory + ' · Too many site exceptions to review. Check Site settings after switching.',
      )
    if (profile.rtcExceptions)
      files.problem(
        directory +
          ' · Site-specific WebRTC rules cannot be copied. Check network settings before joining calls.',
      )
    if (profile.preciseLocationBlocked)
      files.problem(
        directory +
          ' · Arc blocked precise location for some sites. With Profile preferences selected, those sites get no location because approximate location is unavailable.',
      )
    if (profile.skippedFillBlocks)
      files.problem(
        directory +
          ' · Some site-specific autofill limits could not be copied. Review address and payment settings before filling forms.',
      )
    if (profile.skippedRestrictions)
      files.problem(
        directory +
          ' · Some site blocks could not be copied exactly. Review Site settings after switching.',
      )
    if (prefs.provider) {
      profile.changes.noteProvider = prefs.provider
      profile.count++
    }
    const invitation = prefs.favoritesInvitation
    const dismissed = invitation?.values.get(directory) ?? invitation?.unlisted
    if (dismissed !== undefined) {
      profile.changes.dismissedFavorites = dismissed
      profile.count++
    }
    if (prefs.badging.length) {
      profile.changes.badgingDisabledHosts = prefs.badging
      profile.count += prefs.badging.length
    }
    if (prefs.pip.length || prefs.picturePauses.size) {
      const sites = (profile.changes.sites ??= {})
      for (const host of prefs.pip)
        for (const scheme of ['https://', 'http://']) {
          const site = (sites[scheme + host] ??= {})
          site.pictureInPicture = false
        }
      for (const [host, until] of prefs.picturePauses)
        for (const scheme of ['https://', 'http://']) {
          const site = (sites[scheme + host] ??= {})
          site.picturePausedUntil = until
        }
      profile.count += prefs.pip.length + prefs.picturePauses.size
    }
    const local = names.get(directory)
    const name =
      arc.get(directory)?.name ||
      (local && local !== directory ? local : profile.name || local) ||
      directory
    if (!spaces.length) {
      const space: ImportSpace = {
        profile: directory,
        name,
        icon: '',
        theme: emptyTheme,
        pinned: [],
        today: [],
        favorites: [],
      }
      spaces.push(space)
      order.push(space)
    }
    if (!files.optional(directory, () => files.knownProfile(directory)) && plan.source !== 'Markdown')
      files.problem(directory + ' · The sidebar is available, but its User Data folder is missing.')
    const documents = documentLinks(files, spaces, id, directory, archived)
    const cachedIcons = new Set<string>()
    const { bookmarks, bookmarkBackup } = profileBookmarks(files, directory)
    const readingList = articles(directory)
    const urls = new Set<string>()
    pagesOf(spaces[0].favorites, urls, cachedIcons)
    for (const space of spaces) {
      pagesOf(space.pinned, urls, cachedIcons)
      pagesOf(space.today, urls, cachedIcons)
    }
    const history = files.optional(directory + ' · History', () => {
      const path = files.path(['User Data', directory, 'History'])
      if (!path) return
      try {
        return readHistorySource(path, Date.now(), profile.engagement)
      } catch (error) {
        throw new SwitchError(historyFailure(error))
      }
    })
    // The History snapshot now owns only scores with a matching visit.
    profile.engagement.clear()
    const mapped = bindings?.get(directory)
    const panels = little?.get(directory) ?? []
    const blanks = blank?.get(directory) ?? []
    const linked = mapped && boundPages(mapped, spaces, temporary.get(directory))
    // The local bindings also distinguish windows sharing a Space in
    // older layouts without focusedContentID. No History read is needed.
    for (const entry of mapped ?? []) {
      if (linked?.get(entry.tab)?.item !== entry.item) continue
      const frame = currentLayout.windows.find((w) => w.id === entry.window)
      frame?.open.set(entry.item, { profile: id, when: times.get(entry.item) ?? 0 })
    }
    const pinVisits = new Map<string, PinVisit>()
    const navigation =
      history &&
      linked &&
      files.optional(directory + ' · Back and Forward', () => {
        const path = files.path(['User Data', directory, 'History'])
        if (!path) return
        return readTabVisits(path, linked, history.visitTitle, pinVisits)
      })
    const pinned = new Set(urls)
    if (bookmarks) pagesOf(bookmarks.pinned, urls)
    // Temporary pages are optional even when the regular sidebar and
    // history are selected. Count their icons with them, like Archive rows.
    const articleURLs = new Set(readingList.map((item) => item.url))
    const wanted = new Set([...urls, ...articleURLs, ...panels.map((p) => p.url)])
    for (const w of blanks) for (const tab of w.tabs) for (const page of tab.pages) wanted.add(page.url)
    // An approved visit can become the visible page of a pin. Look
    // for the icon of the same document without its fragment as well.
    // Keep it out of the origin fallback and count it with History.
    for (const { stack } of pinVisits.values()) wanted.add(stack.entries[stack.index].url)
    // Resolve only exact web addresses in uniquely matched Spaces.
    // The Archive's own embedded or per-item icon always takes priority.
    const closed = spaces
      .flatMap((space) => archived.get(space) ?? [])
      .filter((page) => !page.favicon && webURL(page.url))
    const webDataStamp = webDataFile(files, directory)?.stamp
    const { archiveIcons: closedIcons, ...tables } = profileTables(
      files,
      directory,
      id,
      {
        wanted,
        sidebar: pinned,
        visited: history?.hasPage,
        archived: new Set(closed.map((page) => page.url)),
      },
      downloadHints,
      where.locale,
    )
    // Repeated visits can share a bitmap in the source but each Archive
    // entry stores its own copy. Limit their total size across Profiles.
    for (const page of closed) {
      const icon = closedIcons.get(page.url)
      if (!icon) continue
      if (icon.length > archiveIconBudget) {
        files.problem('Some archived website icons exceeded the local import limits.')
        break
      }
      archiveIconBudget -= icon.length
      page.favicon = icon
    }
    includeDefaultSearch(
      tables.searches,
      profile.defaultSearch,
      tables.hasSearchList,
      tables.engineAliases,
    )
    // One cached URL may belong to any combination of the optional
    // categories. Send counts by combination to the review, never the URLs.
    const iconGroups = new Map<string, { sources: SwitchCategory[]; count: number }>()
    for (const address of tables.sidebarFallback.keys()) cachedIcons.add(address)
    for (const address of tables.icons.keys()) {
      if (pinned.has(address)) {
        cachedIcons.add(address)
        continue
      }
      const sources: SwitchCategory[] = []
      if (urls.has(address)) sources.push('bookmarks')
      if (articleURLs.has(address)) sources.push('readingList')
      if (history?.hasPage(address)) sources.push('history')
      if (!sources.length) continue
      cachedIcons.add(address)
      const key = sources.join()
      const group = iconGroups.get(key)
      if (group) group.count++
      else iconGroups.set(key, { sources, count: 1 })
    }
    const optionalIcons = [...iconGroups.values()]
    const ranking = commands?.sources.find((s) => s.name === directory)
    const choices = ranking?.choices ?? []
    const actions = ranking?.actions ?? []
    const switches = boundSwitches(ranking?.switches, spaces)
    const withIcon = (page: (typeof panels)[number]) => ({
      ...page,
      favicon: page.favicon ?? tables.icons.get(page.url),
    })
    const littlePages = panels.map(withIcon)
    const blankWindows = blanks.map((w) => ({
      ...w,
      tabs: w.tabs.map((t) => ({ ...t, pages: t.pages.map(withIcon) })),
    }))
    const blankTabs = blankWindows.flatMap((w) => w.tabs)
    const blankPages = blankTabs.flatMap((tab) => tab.pages)
    const blankIcons = blankPages.filter((p) => p.favicon).length
    const littleIcons = littlePages.filter((p) => p.favicon).length
    const blankNavigation = blankPages.filter((p) => navigation?.has(p.item)).length
    const littleNavigation = littlePages.filter((p) => navigation?.has(p.item)).length
    const calendar = calendars?.get(directory)
    const savedPulls = pulls?.get(directory)
    const favorites = spaces[0].favorites.length
    if (favorites > MAX_FAVORITES)
      files.problem(
        name + ' · Favorites beyond the first ' + MAX_FAVORITES + ' will become pinned tabs.',
      )
    const summary: SwitchProfile = {
      id,
      ...(bookmarkBackup && { bookmarkBackup }),
      icon: profile.changes.icon,
      profileColor: profile.changes.profileColor,
      avatarIndex: profile.changes.avatarIndex,
      avatarColors: profile.changes.avatarColors,
      littleSites: prefs.littleSites.byProfile.get(directory),
      searchOrigin: profile.defaultSearch?.origin,
      ...(tables.searches.length && {
        searchShortcuts: reviewSearchShortcuts(tables.searches, profile.defaultSearch),
      }),
      ...(profile.contentRules.length && {
        contentRules: profile.contentRules.map((rule) => ({ ...rule, id: uid() })),
      }),
      cookieReview: profile.cookieReview,
      preloadPages: profile.preloadPages,
      jsonFormatter: profile.jsonFormatter,
      rtcPolicy: profile.changes.rtcPolicy,
      archiveHours: profile.changes.archiveHours,
      downloadFolder: profile.downloadFolder,
      saveFolder: profile.saveFolder,
      saveFormat: profile.saveFormat,
      directory,
      name,
      favorites,
      localFiles: documents.localFiles,
      easels: documents.easels,
      notes: documents.noteCount,
      ...(documents.archiveNotes && { archiveNotes: documents.archiveNotes }),
      spaces: spaces.map(spaceSummary),
      counts: {
        notes: documents.notes.size,
        profile:
          profile.count +
          tables.engineAliases.length +
          Math.max(tables.hasSearchList ? 1 : 0, tables.searches.length),
        bookmarks: bookmarks ? bookmarkItemCount(bookmarks.pinned) : 0,
        ...(readingList.length && { readingList: readingList.length }),
        commands: choices.length,
        actionUsage: actions.length,
        switches: switches.size,
        ...(littlePages.length && { littlePages: littlePages.length }),
        ...(blankWindows.length && { blankWindows: blankWindows.length }),
        ...(calendar && { calendars: calendar.size }),
        ...(savedPulls && { pulls: savedPulls.size }),
        history: history?.preview.visits ?? 0,
        navigation: navigation?.size ?? 0,
        downloads: tables.downloads.length,
        icons: cachedIcons.size + littleIcons + blankIcons,
        extensions: profile.extensions.length,
        ...(profile.jsonFormatter && { jsonFormatter: 1 }),
        ...(profile.pinNewExtensions && { pinNewExtensions: 1 }),
        ...(profile.extensionDeveloperMode && { extensionDeveloperMode: 1 }),
        extensionKeys: Object.keys(profile.extensionKeys).length,
        globalKeyHints: Object.keys(profile.globalKeyHints).length,
        boosts: boosts.filter((b) => b.profileId === id).length,
        boostCSS: boostCSS.filter((d) => d.boost.profileId === id).length,
        boostScripts: boostScripts.filter((d) => d.boost.profileId === id).length,
        media: captures.filter((c) => c.data.profileId === id).length,
      },
      optionalIcons,
      ...(littleIcons && { littleIcons }),
      ...(blankIcons && { blankIcons }),
      ...(blankTabs.length && { blankTabs: blankTabs.length }),
      ...(littleNavigation && { littleNavigation }),
      ...(blankNavigation && { blankNavigation }),
      ...(pinVisits.size && { pinVisits: pinVisits.size }),
      history: history?.preview,
    }
    return {
      id,
      directory,
      name,
      spaces,
      bookmarks,
      readingList,
      documents,
      summary,
      webDataStamp,
      choices,
      actions,
      switches,
      littlePages,
      blankWindows,
      calendar,
      savedPulls,
      profile,
      tables,
      history,
      navigation,
      pinVisits,
    }
  })
  // Space and window order, including recovered and interleaved Spaces,
  // have already been established independently of the Profile list.
  const profiles = orderedProfiles(found, prefs.profileOrder, localState)
  if (commands?.sources.some((s) => !groups.has(s.name)))
    files.problem('Some Command Bar entries did not match a Profile and were left out.')
  if (
    prefs.littleSites.skipped ||
    [...prefs.littleSites.byProfile.keys()].some((key) => !groups.has(key))
  )
    files.problem('Some Little Arc sites or Profile choices were unclear and were left out.')
  const shared: SwitchCounts = {
    ...(sharedBoosts.length && { boosts: sharedBoosts.length }),
    ...(boostCSS.some((d) => !d.boost.profileId) && {
      boostCSS: boostCSS.filter((d) => !d.boost.profileId).length,
    }),
    ...(boostScripts.some((d) => !d.boost.profileId) && {
      boostScripts: boostScripts.filter((d) => !d.boost.profileId).length,
    }),
    media: captures.filter((item) => !item.data.profileId).length,
    archive: 0,
    routes: routes?.entries.length ?? 0,
    layout: layout.count ? 1 : 0,
    shortcuts: keys.labels.length,
    preferences: Object.keys(settings).length + device.labels.length,
    ...(card && { card: 1 }),
    ...(prefs.cardDate && { cardDate: 1 }),
    previews: Object.keys(prefs.previews).length,
  }
  const defaults = switchCategories.flatMap(([k]) =>
    k === 'card' ||
    k === 'cardDate' ||
    k === 'previews' ||
    k === 'pulls' ||
    k === 'littlePages' ||
    k === 'blankWindows' ||
    k === 'globalKeyHints' ||
    k === 'boostScripts' ||
    k === 'boostCSS' ||
    k === 'jsonFormatter' ||
    k === 'extensionDeveloperMode' ||
    (k === 'archive' && archiveBackup) ||
    (k === 'layout' && windowBackup) ||
    (k === 'shortcuts' && shortcutRemovals > 0) ||
    (!setup && ['routes', 'preferences', 'shortcuts', 'layout', 'extensionKeys'].includes(k))
      ? []
      : [k],
  )
  const availableSpaces = new Map(
    profiles.flatMap((p) =>
      p.spaces.flatMap((s) => (s.arcSpaceId ? [[s.arcSpaceId, p.summary] as const] : [])),
    ),
  )
  const archiveGroups: SwitchPreview['archiveGroups'] = []
  for (const [index, s] of archive?.sources.entries() ?? []) {
    const owner = s.original ? availableSpaces.get(s.original) : undefined
    const icons = s.rows.reduce((sum, row) => sum + archiveIcons(row), 0)
    if (owner) {
      owner.counts.archive = (owner.counts.archive ?? 0) + s.rows.length
      if (icons) {
        owner.archiveIcons = (owner.archiveIcons ?? 0) + icons
        owner.counts.icons = (owner.counts.icons ?? 0) + icons
      }
    } else {
      const folders = s.rows.filter((row) => 'folder' in row).length
      const documents = [...archiveDocuments(s)].length
      archiveGroups.push({
        index,
        ...(documents ? { documents } : {}),
        label: (s.original && changedSpaces.get(s.original)) || s.name,
        ...((archiveBackup || s.original) && { needsChoice: true as const }),
        count: s.rows.length,
        ...(icons ? { icons } : {}),
        ...(folders ? { folders } : {}),
      })
      shared.archive = (shared.archive ?? 0) + s.rows.length
    }
  }
  const preview: SwitchPreview = {
    ticket,
    askLittleProfile: prefs.askLittleProfile,
    sidebarSource,
    sidebarFile,
    sidebarVersions: versions,
    ...(windows.length && { windowVersions: windows }),
    ...(windowBackup && {
      windowBackup: {
        ...windowBackup,
        count: layout.windows.length,
        focus: layout.focus
          ? label(plan.spaces.find((s) => s.arcSpaceId === layout.focus)?.name) || undefined
          : undefined,
        width: layout.layout.sidebarWidth,
        hidden: layout.layout.sidebarHidden,
      },
    }),
    ...(archives.length && { archiveVersions: archives }),
    ...(archiveBackup && { archiveBackup }),
    markdownSpaces: detached.length
      ? detached.map((s) => ({
          id: uid(),
          name: label(s.name) || 'Untitled',
          icon: s.icon,
          theme: s.theme,
          favorites: s.favorites.length,
          pins: s.pinned.length,
          today: s.today.length,
          ...counts({ ...s, favorites: [] }),
        }))
      : undefined,
    archiveGroups,
    otherWindows: Math.max(0, layout.windows.length - 1),
    profiles: profiles.map((p) => p.summary),
    ...(plan.recoverable?.length && {
      recoverable: plan.recoverable.map((row) => spaceSummary(row.space)),
    }),
    counts: shared,
    problems: files.problems,
    setup,
    settings: [...preferenceLabels(settings), ...device.labels],
    ...readBlockLists(files),
    dnsReview: dnsReview(localState),
    graphicsReview: graphicsReview(localState),
    ...(card && { card }),
    ...(prefs.cardDate && { cardDate: prefs.cardDate }),
    ...(settings.appearance && { appearance: settings.appearance }),
    previews: preferenceLabels(prefs.previews),
    ...(prefs.optional && { optional: prefs.optional }),
    shortcuts: keys.labels,
    littleKey: keys.shortcuts.little,
    shortcutRemovals,
    defaults,
  }
  return {
    profiles,
    order,
    recoverable: plan.recoverable ?? [],
    detached,
    preview,
    archive,
    routes,
    settings,
    device: device.choices,
    hiddenPaths: device.hiddenPaths,
    previews: prefs.previews,
    layout,
    times,
    keys,
    boosts,
    sharedBoosts,
    boostScripts,
    boostCSS,
    captures,
  }
}
export type SourcePlan = ReturnType<typeof readSource>
