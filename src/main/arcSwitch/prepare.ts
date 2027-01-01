import { originalBoostEdits } from '../../shared/boost'
import { separateWorkspace, type BlankSidebar } from '../../shared/standalone'
import { latestActivity, type TabActivity } from '../../shared/tabActivity'
import type { SourcePlan } from './source'
import type { StagedArticle } from '../readingList'
import type {
  SwitchChoice,
  SwitchCategory,
  SwitchReport,
  SwitchDestination,
  SwitchWindow,
  SwitchCounts,
} from '../../shared/arcSwitch'
import {
  boostDestination,
  cleanCopyName,
  switchCopyName,
  draftCategories,
  captureDestination,
  switchCategories,
  countSwitch,
  assignedSpaces,
  availableCounts,
} from '../../shared/arcSwitch'
import {
  validateWorkspace,
  newSpace,
  newProfile,
  numberUnnamedSpaces,
  defaults,
  tabById,
  pageFor,
  tabFor,
  uid,
  MAX_ARCHIVE,
  MAX_FAVORITES,
} from '../../shared/workspace'
import { suggestRoutes, importRoutes, type RoutePlan } from '../../shared/arcRoutes'
import { importInto, type ImportItem } from '../../shared/transfer'
import { importOpeners } from '../../shared/importOpeners'
import { chooseEngine, setSearchActive, upsertSearch, validateSearch } from '../../shared/search'
import { canBindLittle } from '../../shared/commands'
import type { ReserveLittle } from '../littleShortcut'
import type { ArcDocumentLink, Download, ID, Preferences, Workspace } from '../../shared/types'
import { archiveDocuments, mergeArchive } from '../arcArchive'
import type { ActionUsage, CommandChoice } from '../commandChoices'
import { SwitchError } from './files'
import { applyShortcuts, itemKey } from './layout'
import { restoreLayouts } from './windows'
import { sourcePageKey } from './tabBindings'
import type { ImportedNavigation } from '../navigation'
import { stageBookmarkPage, type StagedBookmarks } from './bookmarkPages'
import { extensionPageURL, type ExtensionPages } from '../../shared/arcLocalPage'

export type StagedSwitch = {
  boardAssets?: ID[]
  data: Workspace
  report: SwitchReport
  hiddenPaths?: string[]
  littleSites: Map<ID, string[]>
  choices: Map<ID, CommandChoice[]>
  actions: Map<ID, ActionUsage[]>
  activity: TabActivity[]
  downloads: Download[]
  navigation: ImportedNavigation[]
  bookmarks: Map<ID, StagedBookmarks>
  readingList: Map<ID, StagedArticle[]>
  routes?: RoutePlan
  settings: SourcePlan['settings']
  card?: SourcePlan['preview']['card']
  cardDate?: string
  keys?: SourcePlan['keys']
  rebindLittle?: string
  setup: boolean
  windows: ReturnType<typeof restoreLayouts>
  blankWindows: (SwitchWindow & {
    blank: BlankSidebar
    pendingNavigation: Map<ID, ImportedNavigation>
  })[]
}
function only(list: string[], keys: string[]) {
  if (!Array.isArray(list) || list.length > keys.length) return false
  const allowed = new Set(keys)
  for (const value of list) if (!allowed.delete(value)) return false
  return true
}
export function selectedSource(plan: SourcePlan, choice: SwitchChoice) {
  if (
    !choice ||
    choice.ticket !== plan.preview.ticket ||
    !only(
      choice.profiles,
      plan.profiles.map((p) => p.id),
    ) ||
    !only(
      choice.recover ?? [],
      (plan.preview.recoverable ?? []).map((s) => s.id),
    ) ||
    (!choice.profiles.length && !choice.recover?.length) ||
    choice.profiles.length + (choice.recover?.length ?? 0) > 100 ||
    !only(
      choice.categories,
      switchCategories.map(([k]) => k),
    ) ||
    typeof choice.reopen !== 'boolean' ||
    (choice.reviewBlockLists !== undefined && typeof choice.reviewBlockLists !== 'boolean') ||
    (choice.blockExceptions !== undefined &&
      !only(choice.blockExceptions, plan.preview.blockExceptions ?? [])) ||
    (choice.reviewDNS !== undefined && typeof choice.reviewDNS !== 'boolean') ||
    (choice.reviewGraphics !== undefined && typeof choice.reviewGraphics !== 'boolean') ||
    (choice.pinBookmarks !== undefined && typeof choice.pinBookmarks !== 'boolean') ||
    (choice.otherWindows !== undefined && typeof choice.otherWindows !== 'boolean')
  )
    throw new SwitchError('Review the selected Profiles and categories again.')
  const selected = plan.profiles.filter((p) => choice.profiles.includes(p.id))
  if (
    choice.bookmarkBackups !== undefined &&
    (!choice.categories.includes('bookmarks') ||
      !only(
        choice.bookmarkBackups,
        selected.filter((p) => p.summary.bookmarkBackup).map((p) => p.id),
      ))
  )
    throw new SwitchError('Review the selected bookmark backups again.')
  if (choice.copyNames !== undefined) {
    const names = choice.copyNames
    if (
      !names ||
      typeof names !== 'object' ||
      Array.isArray(names) ||
      !only(Object.keys(names), choice.profiles) ||
      Object.values(names).some(
        (name) => typeof name !== 'string' || name.length > 64 || cleanCopyName(name) !== name,
      )
    )
      throw new SwitchError('Review the names of the new Profiles again.')
  }
  if (choice.resumePins !== undefined) {
    const groups = choice.resumePins
    if (
      !groups ||
      typeof groups !== 'object' ||
      Array.isArray(groups) ||
      !choice.categories.includes('history') ||
      !choice.categories.includes('navigation') ||
      !only(Object.keys(groups), choice.profiles) ||
      selected.some(
        (p) =>
          Object.hasOwn(groups, p.id) &&
          !only(
            groups[p.id],
            Array.from(p.pinVisits.values(), (entry) => entry.id),
          ),
      )
    )
      throw new SwitchError('Review the pages to resume in your pins again.')
  }

  if (
    (choice.restoreLittlePrompt !== undefined &&
      (typeof choice.restoreLittlePrompt !== 'boolean' ||
        (choice.restoreLittlePrompt && plan.preview.askLittleProfile === undefined))) ||
    (choice.littleSites !== undefined &&
      !only(
        choice.littleSites,
        selected.flatMap((p) => p.summary.littleSites ?? []),
      ))
  )
    throw new SwitchError('Review the Little Arc Profile choices again.')
  for (const category of draftCategories) {
    const groups = choice[category]
    if (groups === undefined) continue
    if (
      !groups ||
      typeof groups !== 'object' ||
      Array.isArray(groups) ||
      !choice.categories.includes(category) ||
      Object.entries(groups).some(
        ([source, ids]) =>
          (source === '' ? !choice.profiles.length : !choice.profiles.includes(source)) ||
          !only(
            ids,
            plan[category].filter((d) => d.boost.profileId === source).map((d) => d.boost.id),
          ),
      )
    ) {
      throw new SwitchError('Review the selected Boost drafts again.')
    }
  }
  const candidates = choice.categories.includes('profile')
    ? selected.filter((p) => p.profile.defaultSearch).map((p) => p.id)
    : []
  if ((choice.blockExceptions?.length ?? 0) * selected.length > 20000)
    throw new SwitchError('Choose fewer ad blocker exceptions or Profiles.')
  if (choice.boostTarget !== undefined && !choice.profiles.includes(choice.boostTarget))
    throw new SwitchError('Choose a selected Profile for your Boosts.')
  if (choice.captureTarget != null && !choice.profiles.includes(choice.captureTarget))
    throw new SwitchError('Choose a selected Profile for your Captures.')
  if (
    choice.rebindLittle !== undefined &&
    (!choice.categories.includes('shortcuts') ||
      choice.rebindLittle !== plan.keys.shortcuts.little ||
      !canBindLittle(choice.rebindLittle, true))
  )
    throw new SwitchError('Review the Little Arc shortcut again.')
  if (
    choice.optional !== undefined &&
    !only(choice.optional, Object.keys(plan.preview.optional?.values ?? {}))
  )
    throw new SwitchError('Review the additional Arc settings again.')
  if (
    choice.reviewCookieProfiles !== undefined &&
    !only(
      choice.reviewCookieProfiles,
      selected.filter((p) => p.profile.cookieReview).map((p) => p.id),
    )
  )
    throw new SwitchError('Review the selected cookie settings again.')
  if (
    choice.contentRules !== undefined &&
    !only(
      choice.contentRules,
      selected.flatMap((p) => p.summary.contentRules?.map((rule) => rule.id) ?? []),
    )
  )
    throw new SwitchError('Review the selected site exceptions again.')
  if (
    choice.preloadProfiles !== undefined &&
    !only(
      choice.preloadProfiles,
      choice.categories.includes('profile')
        ? selected.filter((p) => p.profile.preloadPages).map((p) => p.id)
        : [],
    )
  )
    throw new SwitchError('Review the selected preloading choices again.')
  if (choice.defaultSearchProfiles !== undefined && !only(choice.defaultSearchProfiles, candidates))
    throw new SwitchError('Review the selected search engines again.')
  if (
    choice.pausedSearches !== undefined &&
    !only(
      choice.pausedSearches,
      choice.categories.includes('profile')
        ? selected.flatMap((p) =>
            (p.summary.searchShortcuts ?? [])
              .filter(
                (site) =>
                  !site.inactive &&
                  !(site.defaultCandidate && choice.defaultSearchProfiles?.includes(p.id)),
              )
              .map((site) => site.id),
          )
        : [],
    )
  )
    throw new SwitchError('Review the selected Site Search shortcuts again.')
  if (plan.detached.length) {
    const assignments = choice.spaceTargets
    if (
      !Array.isArray(assignments) ||
      assignments.length !== plan.detached.length ||
      !plan.detached.every(
        (_, i) => assignments[i] === null || choice.profiles.includes(assignments[i]!),
      )
    )
      throw new SwitchError('Choose a Profile for each exported Space or leave it out.')
  }
  if (choice.archiveTargets !== undefined) {
    const valid = new Set(
      selected.flatMap((p) => assignedSpaces(plan.preview, choice, p.summary).map((s) => s.id)),
    )
    if (
      !Array.isArray(choice.archiveTargets) ||
      choice.archiveTargets.length !== plan.preview.archiveGroups.length ||
      choice.archiveTargets.some((t) => t !== null && !valid.has(t))
    )
      throw new SwitchError('Choose an imported Space or skip each unmatched archive group.')
  }
  return selected
}

// Each selected Space with a damaged owner goes to its own fresh
// Profile. Use only references within that Space. Its generated number
// is never an Archive, document, activity, route or window lookup key.
function recoverSpaces(
  plan: SourcePlan,
  choice: SwitchChoice,
  data: Workspace,
  report: SwitchReport,
  included: Set<SourcePlan['order'][number]>,
) {
  if (!choice.recover?.length) return
  const positions = [0]
  for (const space of plan.order)
    positions.push(positions[positions.length - 1] + Number(included.has(space)))
  let inserted = 0
  for (const [index, { space, before }] of plan.recoverable.entries()) {
    const row = plan.preview.recoverable?.[index]
    if (!row || !choice.recover.includes(row.id)) continue
    const profile = newProfile('Recovered · ' + row.name)
    profile.dismissedFavorites = true
    data.profiles.push(profile)
    const target = newSpace(space.name, profile.id, space.theme, space.icon)
    target.id = row.id
    data.spaces.splice(positions[before] + inserted++, 0, target)
    const openers = importOpeners(itemKey)
    let folders = 0
    const importer = importInto(
      data,
      target.id,
      (source, id) => {
        openers.record(source, tabById(data, id)!, profile.id)
      },
      () => folders++,
    )
    for (const entry of space.pinned) importer.add(entry, 'pinned')
    for (const entry of space.today) importer.add(entry, 'today')
    openers.resolve()
    report.profiles.push({
      id: profile.id,
      recovered: true,
      name: profile.name,
      directory: '',
      spaceId: target.id,
      spaces: 1,
      pages: importer.count(),
      folders,
      counts: {},
      extensions: [],
    })
  }
}

export function prepareSwitch(plan: SourcePlan, choice: SwitchChoice, now = Date.now()): StagedSwitch {
  const original = selectedSource(plan, choice)
  // Recovery without a recognized Profile is a quiet sidebar-only copy.
  if (!original.length)
    choice = {
      ticket: choice.ticket,
      profiles: [],
      recover: choice.recover,
      categories: [],
      reopen: false,
    }
  const issues = [...plan.preview.problems]
  const assigned = new Map<string, SourcePlan['order'][number]>()
  const selected = original.map((profile) => {
    if (!plan.detached.length) return profile
    const entries = plan.detached.filter((_, i) => choice.spaceTargets![i] === profile.id)
    if (!entries.length) return profile
    const summary = { ...profile.summary, spaces: assignedSpaces(plan.preview, choice, profile.summary) }
    const favorites = JSON.stringify(entries[0].favorites)
    const separate = entries.some((s) => JSON.stringify(s.favorites) !== favorites)
    if (separate)
      issues.push(
        profile.name + ' · Different Favorites lists are preserved in a Favorites folder in each Space.',
      )
    else if (entries[0].favorites.length > MAX_FAVORITES)
      issues.push(profile.name + ' · Additional Favorites became pinned tabs.')
    const spaces = entries.map((space, i) => {
      const copy =
        separate && space.favorites.length
          ? {
              ...space,
              favorites: [],
              pinned: [
                { type: 'group' as const, name: 'Favorites', children: space.favorites },
                ...space.pinned,
              ],
            }
          : space
      assigned.set(summary.spaces[i].id, copy)
      return copy
    })
    return { ...profile, summary, spaces }
  })
  const order = [
    ...(plan.preview.markdownSpaces ?? []).flatMap((s) => assigned.get(s.id) ?? []),
    ...plan.order,
  ]
  const use = (id: SwitchCategory) => choice.categories.includes(id)
  const data: Workspace = {
    schema: 1,
    items: {},
    profiles: [],
    spaces: [],
    settings: defaults(),
    lastSpaceId: '',
    boosts: [],
    media: [],
    archive: [],
    docs: {},
    onboarded: true,
  }
  const report: SwitchReport = {
    id: choice.ticket,
    when: now,
    profiles: [],
    counts: {},
    spaceId: '',
    backup: '',
    skipped: issues,
    ...(choice.restoreLittlePrompt && { askLittleProfile: plan.preview.askLittleProfile }),
    ...(choice.reviewBlockLists && plan.preview.blockLists && { blockLists: plan.preview.blockLists }),
    ...(choice.blockExceptions?.length && { blockExceptionCount: choice.blockExceptions.length }),
    ...(choice.reviewDNS && plan.preview.dnsReview && { dnsReview: plan.preview.dnsReview }),
    ...(choice.reviewGraphics &&
      typeof plan.preview.graphicsReview === 'boolean' && {
        graphicsReview: plan.preview.graphicsReview,
      }),
    ...(use('preferences') && Object.keys(plan.device).length && { device: plan.device }),
  }
  const resumePins = new Set(Object.values(choice.resumePins ?? {}).flat())
  const approvedContent = new Set(choice.contentRules)
  const pausedSearches = new Set(choice.pausedSearches)
  const approvedSites = new Set(choice.littleSites)
  const littleSites = new Map<ID, string[]>()
  const choices = new Map<ID, CommandChoice[]>()
  const actions = new Map<ID, ActionUsage[]>()
  const activity: TabActivity[] = []
  const downloads: Download[] = []
  const navigation: ImportedNavigation[] = []
  const bookmarks = new Map<ID, StagedBookmarks>()
  const readingList = new Map<ID, StagedArticle[]>()
  const destinations = new Map<ID, SwitchDestination>()
  const extensionPages = new Map<ID, ExtensionPages>()
  const spaces = new Map(selected.flatMap((p) => p.spaces.map((space) => [space, p] as const)))
  const targetIds = new Map(
    selected.flatMap((p) => p.spaces.map((s, i) => [s, p.summary.spaces[i].id] as const)),
  )
  const folders = new Map<string, ID>()
  const todayGroups = new Map<string, ID>()
  const openers = importOpeners(itemKey)
  const selectedTabs = new Map<ID, { id: ID; when: number }>()
  let focused = ''
  for (const p of selected) {
    const profile = newProfile(switchCopyName(p, choice))
    profile.id = p.id
    let pausedSearchCount = 0
    if (use('profile')) {
      if (p.profile.changes.icon) delete profile.avatarIndex
      Object.assign(profile, p.profile.changes)
      if (choice.preloadProfiles?.includes(p.id)) profile.preloadPages = p.profile.preloadPages
      // Arc seeds these shortcuts once. Absence from a saved list is a
      // user decision, including the case where every site was removed.
      if (p.tables.hasSearchList) profile.searches = []
      for (const site of p.tables.searches) {
        const paused = pausedSearches.has(site.id)
        const entry = validateSearch(profile, {
          ...site,
          ...(paused && { inactive: true }),
          id: profile.searches.find((s) => s.keyword === site.keyword)?.id ?? site.id,
        })
        if (typeof entry !== 'string') {
          upsertSearch(profile, entry)
          if (paused) pausedSearchCount++
        }
      }
      // Apply the reviewed set together so exchanged shortcuts survive.
      if (p.tables.engineAliases.length)
        profile.engineAliases = Object.fromEntries(
          p.tables.engineAliases.map(({ engine, name, keyword }) => [engine, { name, keyword }]),
        )
      // Only a Profile ID crosses back from the review screen. The exact
      // endpoint and shortcut come from the corresponding inspected snapshot.
      if (choice.defaultSearchProfiles?.includes(p.id)) {
        const candidate = p.profile.defaultSearch
        const site = profile.searches.find((s) => s.template === candidate?.template)
        if (!site || !candidate) throw new SwitchError('Review the selected search engine again.')
        setSearchActive(profile, site.id, true)
        if (!chooseEngine(profile, 'site:' + site.id, candidate.template))
          throw new SwitchError('Review the selected search engine again.')
      }
    }
    // The scan supplies the exact Profile, origin and switch. Each
    // approval is a new decision. Leave the inspected snapshot intact.
    const approved = p.summary.contentRules?.filter((item) => approvedContent.has(item.id))
    if (approved?.length) {
      profile.sites = { ...profile.sites }
      const now = Date.now()
      for (const { origin, key } of approved) {
        const site = profile.sites[origin]
        profile.sites[origin] = {
          ...site,
          permissions: { ...site?.permissions, [key]: 'allow' },
          permissionChanges: { ...site?.permissionChanges, [key]: now },
        }
      }
    }
    if (choice.blockExceptions?.length) {
      // Only the new Profiles receive reviewed exceptions. Don't alter
      // the preview, the source Profile’s other site settings or the
      // cookie-banner filter. A hostname grants no wildcard subdomains.
      profile.sites = { ...profile.sites }
      for (const host of choice.blockExceptions)
        for (const origin of ['https://' + host, 'http://' + host])
          profile.sites[origin] = { ...profile.sites[origin], blockAds: false }
    }
    for (const [id, link] of p.documents.links) {
      if (p.documents.archiveOnly.has(id)) continue
      const note = use('notes') && p.documents.notes.get(id)
      if (note) data.docs[id] = note
      else (profile.pendingDocuments ??= {})[id] = link
    }
    // A Profile can remember either choice even with no extensions left.
    if (use('jsonFormatter') && p.profile.jsonFormatter) profile.jsonDisplay = p.profile.jsonFormatter
    if (use('pinNewExtensions') && p.profile.pinNewExtensions) profile.pinNewExtensions = true
    if (use('extensionDeveloperMode') && p.profile.extensionDeveloperMode)
      profile.extensionDeveloperMode = true
    if (use('extensions')) {
      profile.pinnedExtensions = p.profile.extensions.filter((e) => e.pinned).map((e) => e.id)
      if (use('extensionKeys') && Object.keys(p.profile.extensionKeys).length)
        profile.extensionShortcuts = p.profile.extensionKeys
      if (use('globalKeyHints') && Object.keys(p.profile.globalKeyHints).length)
        profile.importedGlobalShortcuts = p.profile.globalKeyHints
    }
    data.profiles.push(profile)
    // Archive icons are tallied after deduplication and assignment of
    // other groups such as Little Arc, even when they have no Space ID.
    const possible = availableCounts(
      p.summary,
      choice.categories.filter((c) => c !== 'archive'),
      choice.bookmarkBackups,
    )
    const counts: SwitchCounts = {}
    for (const [key] of switchCategories)
      if (
        key !== 'archive' &&
        key !== 'boostScripts' &&
        key !== 'boostCSS' &&
        ((key !== 'extensionKeys' && key !== 'globalKeyHints') || use('extensions')) &&
        use(key) &&
        possible[key]
      )
        counts[key] = possible[key]
    const destination: SwitchDestination = {
      id: p.id,
      searchOrigin: profile.defaultSearchId ? p.profile.defaultSearch?.origin : undefined,
      ...(approved?.length && { contentRuleCount: approved.length }),
      ...(pausedSearchCount && { pausedSearchCount }),
      ...(choice.reviewCookieProfiles?.includes(p.id) && { cookieReview: p.profile.cookieReview }),
      archiveHours: use('profile') ? p.summary.archiveHours : undefined,
      downloadFolder: use('profile') ? p.profile.downloadFolder : undefined,
      saveFolder: use('profile') ? p.profile.saveFolder : undefined,
      saveFormat: use('profile') ? p.profile.saveFormat : undefined,
      name: profile.name,
      ...(profile.name !== p.name && { sourceName: p.name }),
      directory: p.directory,
      spaceId: '',
      spaces: p.spaces.length,
      pages: 0,
      folders: 0,
      counts,
      extensions: use('extensions') ? p.profile.extensions : [],
    }
    if (use('readingList') && p.readingList.length)
      readingList.set(
        p.id,
        p.readingList.map((row) => ({
          ...row,
          icon: use('icons') ? p.tables.icons.get(row.url) : undefined,
        })),
      )
    if (counts.bookmarks && p.bookmarks?.pinned.length) {
      if (p.summary.bookmarkBackup) destination.usedBookmarkBackup = true
      bookmarks.set(p.id, {
        items: p.bookmarks.pinned,
        icons: use('icons') ? p.tables.icons : undefined,
      })
    }
    const sites = p.summary.littleSites?.filter((host) => approvedSites.has(host))
    if (sites?.length) littleSites.set(p.id, sites)
    destinations.set(p.id, destination)
    if (destination.extensions.length) extensionPages.set(p.id, p.profile.extensionPages)
    report.profiles.push(destination)
    if (use('commands') && p.choices.length) choices.set(p.id, p.choices)
    if (use('actionUsage') && p.actions.length) actions.set(p.id, p.actions)
    if (use('downloads')) downloads.push(...p.tables.downloads)
  }
  // Preserve interleaving. Repeating the Profile loop here would change
  // Personal, Work, Reading into Personal, Reading, Work.
  for (const space of order) {
    const p = spaces.get(space)
    if (!p) continue
    const dest = destinations.get(p.id)!
    const first = !dest.spaceId
    const target = newSpace(space.name, p.id, space.theme, space.icon)
    if (space.automaticName) target.automaticName = true
    target.id = targetIds.get(space)!
    data.spaces.push(target)
    if (first) dest.spaceId = target.id
    if (space.arcSpaceId) {
      target.arcSpaceId = space.arcSpaceId
      if (use('layout') && plan.layout.focus.toLowerCase() === space.arcSpaceId) focused = target.id
    }
    const liveFolders = new Map<ImportItem, ID>()
    const importer = importInto(
      data,
      target.id,
      (source, id) => {
        const tab = tabById(data, id)!
        if (source.todayGroup && tab.todayGroup && use('layout'))
          todayGroups.set(itemKey(source.todayGroup.id), tab.todayGroup.id)
        let latest = 0,
          explicit = false
        for (const raw of source.sourceIds ?? []) {
          const key = itemKey(raw)
          latest = Math.max(
            latest,
            plan.times.get(key) ?? 0,
            (use('layout') ? plan.layout.dates.get(key) : undefined) ?? 0,
            (use('layout') ? plan.layout.created.get(key) : undefined) ?? 0,
          )
          if (
            use('layout') &&
            ((!plan.layout.focus && key === plan.layout.active) ||
              (target.arcSpaceId && plan.layout.recent.get(target.arcSpaceId) === key))
          )
            explicit = true
        }
        const calendar = use('calendars') && p.calendar?.get(source)
        if (calendar) tab.calendar = { ...calendar }
        const liveFolder = liveFolders.get(source)
        if (liveFolder && source.livePull)
          tab.originalPull = { folderId: liveFolder, profileId: p.id, url: source.livePull }
        const pull = use('pulls') && p.savedPulls?.get(source)
        if (pull) {
          const folderId = liveFolders.get(pull.folder)
          if (folderId) tab.savedPull = { ...pull.card, folderId, profileId: p.id }
        }
        const times = use('switches') && p.switches.get(source)
        if (times) {
          latest = Math.max(latest, times[0])
          activity.push({ id, profileId: p.id, times })
        }
        openers.record(source, tab, p.id)
        if (latest) {
          tab.lastActive = latest
          // Keep ordering but allow a full archive interval to visit Today.
          tab.receivedAt = now
        }
        if (explicit || latest > (selectedTabs.get(target.id)?.when ?? 0))
          selectedTabs.set(target.id, { id, when: explicit ? Infinity : latest })
        for (const [index, page] of tab.pages.entries()) {
          stageBookmarkPage(page, bookmarks.get(p.id))
          const extensionPage = source.pages[index]?.extensionPage
          if (extensionPage) {
            const url = extensionPageURL(extensionPage, extensionPages.get(p.id))
            if (page.home?.url === page.url) page.home.url = url
            page.url = url
          }
          const key = sourcePageKey(source, index)
          if (use('icons')) {
            const icon =
              source.pages[index]?.favicon ??
              p.tables.icons.get(page.url) ??
              p.tables.sidebarFallback.get(page.url)
            if (icon) {
              page.favicon = icon
              if (page.home) page.home.favicon = icon
            }
          }
          if (use('history') && use('navigation')) {
            const pin = p.pinVisits.get(key)
            if (pin && resumePins.delete(pin.id)) {
              if (!page.home || page.home.url !== pin.stack.entries[0].url || page.home.url !== page.url)
                throw new SwitchError('The destination for one of the selected pins changed.')
              const current = pin.stack.entries[pin.stack.index]
              page.url = current.url
              page.title = current.title
              page.favicon = use('icons') ? p.tables.icons.get(page.url) : undefined
              navigation.push({ profile: p.id, page: page.id, url: page.url, stack: pin.stack })
              dest.counts.navigation = (dest.counts.navigation ?? 0) + 1
            } else {
              const stack = p.navigation?.get(key)
              if (stack && stack.entries[stack.index]?.url === page.url)
                navigation.push({ profile: p.id, page: page.id, url: page.url, stack })
            }
          }
        }
      },
      (item, id) => {
        dest.folders++
        const folder = data.items[id]
        if (folder?.kind === 'folder' && item.live) {
          folder.pendingGitHub = true
          if (item.filters) folder.pendingFilters = { ...item.filters }
          liveFolders.set(item, id)
          for (const child of item.children)
            if (child.type === 'tab' && child.livePull) liveFolders.set(child, id)
          if (item.hiddenRepositories) folder.hiddenRepositories = item.hiddenRepositories.slice()
          if (item.hiddenPulls) folder.hiddenPulls = item.hiddenPulls.slice()
          ;(dest.liveFolders ??= []).push(folder.id)
        }
        if (folder?.kind === 'folder' && use('layout') && item.sourceId) {
          const key = itemKey(item.sourceId)
          folders.set(key, id)
          folder.open = plan.layout.expanded.has(key)
        }
      },
      true,
    )
    if (first) {
      const n = space.favorites.length
      for (const [i, fav] of space.favorites.entries())
        importer.add(fav, i < MAX_FAVORITES ? 'favorites' : 'pinned')
      if (!n) data.profiles.find((v) => v.id === p.id)!.dismissedFavorites ??= true
    }
    for (const tab of space.pinned) importer.add(tab, 'pinned')
    for (const tab of space.today) importer.add(tab, 'today')
    if (first && bookmarks.has(p.id) && choice.pinBookmarks !== false && p.bookmarks?.pinned.length)
      importer.add({ type: 'group', name: 'Bookmarks', children: p.bookmarks.pinned }, 'pinned')
    dest.pages += importer.count()
    if (space.arcSpaceId && use('layout')) target.collapsed = plan.layout.collapsed.has(space.arcSpaceId)
  }
  openers.resolve()
  const frames = use('layout') ? plan.layout.windows.slice(0, choice.otherWindows ? 20 : 1) : []
  const firstSelected = data.spaces[0]?.id
  recoverSpaces(plan, choice, data, report, new Set(spaces.keys()))
  data.lastSpaceId = report.spaceId = focused || firstSelected || data.spaces[0].id
  if (choice.reopen)
    for (const space of data.spaces) {
      const last = selectedTabs.get(space.id)
      if (last) {
        space.activeId = last.id
        if (!frames.length) tabById(data, last.id)!.sleeping = false
      }
    }
  if (use('archive') && plan.archive) {
    const all = new Set(plan.order.map((s) => s.arcSpaceId).filter(Boolean))
    const local = new Map(data.spaces.filter((s) => s.arcSpaceId).map((s) => [s.arcSpaceId, s.id]))
    const manual = new Map(
      plan.preview.archiveGroups.map((s, i) => [s.index, choice.archiveTargets?.[i] ?? null]),
    )
    const targets = plan.archive.sources.map((s, i) =>
      s.original && all.has(s.original) ? (local.get(s.original) ?? null) : (manual.get(i) ?? null),
    )
    const excluded = plan.archive.sources.reduce(
      (n, source, i) => n + (targets[i] ? 0 : source.rows.length),
      0,
    )
    if (excluded)
      report.skipped.push(
        excluded +
          (plan.archive.sources.some((source) => source.rows.some((row) => 'folder' in row))
            ? ' Archive items'
            : ' archived tabs') +
          ' had no selected destination.',
      )
    if (targets.some(Boolean)) {
      const merged = mergeArchive(
        data,
        plan.archive,
        targets,
        120_000,
        use('icons'),
        (page, space, original) => {
          // Manually placing an unmatched group doesn't prove that its
          // folder numbers refer to the destination's bookmark database.
          const matched = original && original === space.arcSpaceId
          stageBookmarkPage(page, matched ? bookmarks.get(space.profileId) : undefined)
        },
        extensionPages,
      )
      data.archive = merged.archive
      if (plan.preview.archiveBackup && (data.archive.length || merged.archiveFolders?.length))
        report.archiveDate = plan.preview.archiveBackup.date
      if (merged.archiveFolders?.length) {
        data.archiveFolders = merged.archiveFolders
        for (const folder of data.archiveFolders) {
          const c = destinations.get(folder.profileId)!.counts
          c.archive = (c.archive ?? 0) + 1
        }
      }
      if (merged.duplicate)
        report.skipped.push(merged.duplicate + ' identical archive entries were combined.')
      // Attach only documents that survived assignment, deduplication
      // and the archive capacity check. Unmatched groups have no automatic
      // access to the chosen Profile's document folder.
      const refs = new Map<string, ArcDocumentLink>()
      for (const [i, source] of plan.archive.sources.entries()) {
        if (!targets[i]) continue
        for (const page of archiveDocuments(source)) refs.set(page.url, page.document!)
      }
      const profiles = new Map(data.profiles.map((p) => [p.id, p]))
      const docs = new Map(selected.map((p) => [p.id, p.documents]))
      for (const row of data.archive) {
        const c = destinations.get(row.profileId)!.counts
        c.archive = (c.archive ?? 0) + 1
        const profile = profiles.get(row.profileId)!
        for (const pane of row.tab.pages) {
          if (pane.favicon) c.icons = (c.icons ?? 0) + 1
          const ref = refs.get(pane.url)
          if (!ref) continue
          const id = pane.url.split('/').at(-1)!
          if (data.docs[id] || profile.pendingDocuments?.[id]) continue
          const known = docs.get(row.profileId)!
          const note = use('notes') && known.archiveOnly.has(id) && known.notes.get(id)
          if (note) {
            data.docs[id] = note
            c.notes = (c.notes ?? 0) + 1
          } else (profile.pendingDocuments ??= {})[id] = ref
        }
      }
    }
  }
  // Open Blank Windows after publication. They have no entries in the
  // saved sidebar, Archive or session to restore on a subsequent launch.
  const blankWindows: StagedSwitch['blankWindows'] = []
  if (use('blankWindows')) {
    for (const p of selected) {
      const spaceId = destinations.get(p.id)!.spaceId
      for (const saved of p.blankWindows) {
        const pendingNavigation = new Map<ID, ImportedNavigation>()
        const blank: BlankSidebar = { profileId: p.id, tabs: [], active: null }
        const layout: SwitchWindow['layout'] = { ...saved.layout }
        const local = separateWorkspace(data, 'blank', p.id)
        const importer = importInto(local, local.lastSpaceId)
        const openers = importOpeners(itemKey)
        for (const item of saved.tabs) {
          const id = importer.add(item, 'today')!
          const tab = tabById(local, id)!
          tab.lastActive = item.lastActive || now
          if (item.todayGroup && tab.todayGroup && saved.foldedGroups.has(item.todayGroup.id))
            (layout.foldedGroups ??= {})[tab.todayGroup.id] = true
          if (choice.reopen && item.sourceIds.includes(saved.active)) {
            blank.active = tab.id
            delete tab.sleeping
            delete tab.unread
          }
          for (const [i, source] of item.pages.entries()) {
            const page = tab.pages[i]
            if (use('icons') && source.favicon) page.favicon = source.favicon
            const stack = use('history') && use('navigation') && p.navigation?.get(source.item)
            if (stack && stack.entries[stack.index]?.url === page.url)
              pendingNavigation.set(page.id, { profile: p.id, page: page.id, url: page.url, stack })
          }
          openers.record(item, tab, p.id)
          blank.tabs.push(tab)
        }
        openers.resolve()
        blankWindows.push({ spaceId, selection: {}, layout, blank, pendingNavigation })
      }
    }
  }
  if (use('littlePages')) {
    // Little Arc's temporary Space is local to the panel. Keep its page
    // asleep in the same Profile, separate from ordinary closed tabs.
    for (const p of selected) {
      const first = destinations.get(p.id)!.spaceId
      const spaceId =
        data.spaces.find((s) => s.id === report.spaceId && s.profileId === p.id)?.id ?? first
      for (const saved of p.littlePages) {
        const page = pageFor(saved.url, saved.title, use('icons') ? saved.favicon : undefined)
        if (saved.muted) page.muted = true
        const stack = use('history') && use('navigation') && p.navigation?.get(saved.item)
        if (stack && stack.entries[stack.index]?.url === page.url)
          navigation.push({ profile: p.id, page: page.id, url: page.url, stack })
        const when = saved.when || now
        data.archive.push({
          id: uid(),
          profileId: p.id,
          when,
          from: { spaceId, zone: 'today' },
          reason: 'little',
          tab: tabFor(page, when),
        })
      }
    }
    data.archive.sort((a, b) => b.when - a.when)
  }
  if (use('boosts')) {
    data.boosts = plan.boosts.filter((b) => destinations.has(b.profileId))
    if (plan.sharedBoosts.length) {
      const profileId = boostDestination(report.profiles, choice)
      const target = destinations.get(profileId)!
      target.counts.boosts = (target.counts.boosts ?? 0) + plan.sharedBoosts.length
      for (const boost of plan.sharedBoosts) data.boosts.push({ ...boost, profileId })
    }
  }
  // Don't mutate this scan's objects or set any of the executable fields.
  // Both drafts can share a Boost, even if its visual design was left out.
  for (const category of draftCategories) {
    const groups = choice[category]
    if (!use(category) || !groups) continue
    const chosen = new Set(Object.values(groups).flat())
    const index = new Map(data.boosts.map((b, i) => [b.id, i]))
    for (const { boost, host, text } of plan[category]) {
      if (!chosen.has(boost.id)) continue
      const profileId = boost.profileId || boostDestination(report.profiles, choice)
      const target = destinations.get(profileId)!
      const position = index.get(boost.id)
      const base =
        position === undefined ? { ...boost, ...originalBoostEdits(), profileId } : data.boosts[position]
      const entry = {
        ...base,
        enabled: false,
        ...(category === 'boostCSS'
          ? { css: '', cssOrigin: undefined, styleDraft: { host, text } }
          : { js: '', jsEnabled: false, jsOrigin: undefined, scriptDraft: { host, text } }),
      }
      if (position === undefined) data.boosts.push(entry)
      else data.boosts[position] = entry
      target.counts[category] = (target.counts[category] ?? 0) + 1
    }
  }
  if (use('media')) {
    const target = captureDestination(plan.preview, choice)
    for (const { data: image } of plan.captures) {
      const profileId = image.profileId ?? target
      const owner = profileId && destinations.get(profileId)
      if (!owner) continue
      if (!image.profileId) owner.counts.media = (owner.counts.media ?? 0) + 1
      data.media.push({ ...image, profileId: owner.id })
    }
  }
  const windows = restoreLayouts(
    data,
    frames,
    report.spaceId,
    choice.reopen,
    openers.mapped,
    folders,
    todayGroups,
  )
  if (frames.length > 0) {
    report.layout = plan.layout.layout
    if (plan.preview.windowBackup) report.windowDate = plan.preview.windowBackup.date
    if (frames.length > windows.length)
      report.skipped.push(
        frames.length - windows.length + ' windows had no matching Space in the selected Profiles.',
      )
  }
  if (resumePins.size)
    throw new SwitchError('Some selected pins were missing. Review your selection again.')
  report.counts = countSwitch(report.profiles.map((v) => v.counts))
  const card = use('card') ? plan.preview.card : undefined
  if (card) report.counts.card = 1
  const cardDate = use('cardDate') ? plan.preview.cardDate : undefined
  if (cardDate) report.counts.cardDate = 1
  if (use('previews') && Object.keys(plan.previews).length)
    report.counts.previews = Object.keys(plan.previews).length
  const optional: SourcePlan['settings'] = {}
  for (const key of choice.optional ?? []) optional[key] = plan.preview.optional!.values[key]
  numberUnnamedSpaces(data.spaces)
  validateWorkspace(data)
  return {
    data,
    report,
    hiddenPaths: use('preferences') && plan.device.hiddenMediaPaths ? plan.hiddenPaths : undefined,
    littleSites,
    choices,
    actions,
    activity: latestActivity(activity),
    downloads,
    navigation,
    bookmarks,
    readingList,
    windows,
    blankWindows,
    routes: use('routes') ? plan.routes : undefined,
    keys: use('shortcuts') ? plan.keys : undefined,
    rebindLittle: choice.rebindLittle,
    card,
    cardDate,
    settings: {
      ...(use('preferences') ? plan.settings : {}),
      ...(use('previews') ? plan.previews : {}),
      ...optional,
    },
    setup: plan.preview.setup,
  }
}

// Skip the example Spaces only for a pristine setup screen. Never replace
// an already-used sidebar or bind a source Profile by display name.
export function isStarter(data: Workspace) {
  if (
    data.onboarded ||
    data.profiles.length !== 1 ||
    data.spaces.length !== 2 ||
    data.profiles[0].favorites.length ||
    data.archive.length ||
    data.archiveFolders?.length ||
    data.boosts.length ||
    data.media.length ||
    Object.keys(data.docs).length
  )
    return false
  const [one, two] = data.spaces
  const items = Object.values(data.items)
  if (
    one.name !== 'Personal' ||
    two.name !== 'Work' ||
    one.today.length ||
    two.today.length ||
    two.pinned.length ||
    one.pinned.length !== 2 ||
    items.length !== 4
  )
    return false
  const urls = new Set(['arc://welcome', 'arc://basics', 'arc://shortcuts'])
  for (const item of items) {
    if (item.kind === 'folder') {
      if (item.name !== 'Arc Basics') return false
    } else if (item.name || item.pages.length !== 1 || !urls.delete(item.pages[0].url)) return false
  }
  return urls.size === 0
}

// Recompute the entire assignment from the old set on failure. A swap
// can make a second command depend on Little Arc giving up its old key.
function keyPlan(before: Preferences, keys: StagedSwitch['keys'], protectLittle: boolean) {
  const values = {
    ...before,
    shortcuts: { ...before.shortcuts },
    priorities: { ...before.priorities },
  }
  if (!keys) return { values, count: 0, conflicts: 0, protected: false }
  const incoming = { ...keys, shortcuts: { ...keys.shortcuts }, priorities: { ...keys.priorities } }
  const kept = protectLittle && Object.hasOwn(incoming.shortcuts, 'little')
  if (kept) {
    delete incoming.shortcuts.little
    delete incoming.priorities.little
  }
  const count = applyShortcuts(values, incoming)
  return { values, count, conflicts: keys.labels.length - Number(kept) - count, protected: kept }
}

export function assignSwitchKeys(
  before: Preferences,
  next: Preferences,
  { keys, report, rebindLittle }: StagedSwitch,
  reserve?: ReserveLittle,
) {
  const reviewed = !!rebindLittle && rebindLittle === keys?.shortcuts.little
  const differentKey = keys?.shortcuts.little !== before.shortcuts.little
  let plan = keyPlan(before, keys, next.globalLittle && differentKey && !reviewed)
  const changed = before.globalLittle !== next.globalLittle
  const moved = next.globalLittle && before.shortcuts.little !== plan.values.shortcuts.little
  const conflict = next.globalLittle && reviewed && rebindLittle !== plan.values.shortcuts.little
  const attempt = reserve && (moved || changed)
  const finish = attempt && !conflict ? reserve(next.globalLittle, plan.values.shortcuts) : undefined
  if (attempt && !finish) {
    next.globalLittle = before.globalLittle
    if (changed && report.counts.preferences) report.counts.preferences--
    if (moved || before.globalLittle) plan = keyPlan(before, keys, true)
    report.skipped.push('The Little Arc shortcut could not be changed. Check its key in Settings.')
  } else if (plan.protected) {
    report.skipped.push('Little Arc uses a global shortcut. Change its key in Settings.')
  }
  next.shortcuts = plan.values.shortcuts
  next.priorities = plan.values.priorities
  if (keys) report.counts.shortcuts = plan.count
  if (plan.conflicts > 0)
    report.skipped.push(
      plan.conflicts === 1
        ? '1 shortcut conflicts with an existing shortcut.'
        : plan.conflicts + ' shortcuts conflict with existing shortcuts.',
    )
  return finish
}

export function combine(current: Workspace, bundle: StagedSwitch) {
  const { data, report, settings, keys, routes } = bundle
  const pristine = bundle.setup && isStarter(current)
  const previousData = pristine ? undefined : current
  const next: Workspace = {
    ...current,
    onboarded: true,
    lastSpaceId: data.lastSpaceId,
    profiles: [...(previousData?.profiles ?? []), ...data.profiles],
    spaces: [...(previousData?.spaces ?? []), ...data.spaces],
    items: { ...previousData?.items, ...data.items },
    archive: [...current.archive, ...data.archive].sort((a, b) => b.when - a.when),
    boosts: [...current.boosts, ...data.boosts],
    media: [...current.media, ...data.media],
    docs: { ...current.docs, ...data.docs },
    settings: {
      ...current.settings,
      ...settings,
      ...(bundle.cardDate && { memberSince: bundle.cardDate }),
      ...(bundle.card && { memberDesign: bundle.card.design }),
      ...(bundle.card?.title && { memberNickname: bundle.card.title }),
      portrait: { ...current.settings.portrait, ...settings.portrait },
      shortcuts: { ...current.settings.shortcuts },
      priorities: { ...current.settings.priorities },
    },
  }
  if (data.archiveFolders?.length)
    next.archiveFolders = [...(current.archiveFolders ?? []), ...data.archiveFolders].sort(
      (a, b) => b.when - a.when,
    )
  const entries = next.archive.length + (next.archiveFolders?.length ?? 0)
  if (entries > 250_000)
    throw new SwitchError(
      'Too many combined archived tabs. Keep the existing Archive and try without Archived Tabs.',
    )
  if (entries > MAX_ARCHIVE)
    next.archiveCapacity = Math.max(
      current.archiveCapacity ?? 0,
      Math.min(250_000, entries + MAX_ARCHIVE),
    )
  if (report.layout) {
    Object.assign(next.settings, report.layout)
    report.counts.layout = 1
  }
  // The existing browser window has its own layout. A per-window setting
  // takes precedence, then the global toolbar preference applies immediately.
  // An older Arc timer is an explicit choice, including Off. Don't
  // leave a level from a previous switch in charge of that timer.
  if (settings.sleepMinutes !== undefined && !settings.memorySaver) delete next.settings.memorySaver
  if (settings.toolbar !== undefined && report.layout?.toolbar === undefined)
    report.layout = { ...report.layout, toolbar: settings.toolbar }
  const appliedSettings =
    Object.keys(settings).length -
    (report.counts.previews ?? 0) +
    Object.keys(report.device ?? {}).length
  if (appliedSettings) report.counts.preferences = appliedSettings
  if (keys) assignSwitchKeys(current.settings, next.settings, bundle)
  if (routes) {
    // Match only the newly created Spaces. Earlier imports may share
    // source UUIDs and must never become new routing destinations.
    const targets = suggestRoutes(routes, data.spaces, report.profiles)
    report.counts.routes = importRoutes(next, routes, targets)
    const skipped = targets.filter((t) => !t).length
    if (skipped) report.skipped.push(skipped + ' routes had no selected destination.')
  }
  numberUnnamedSpaces(next.spaces)
  return validateWorkspace(next)
}
