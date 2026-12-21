import type { SwitchProfile, SwitchProgress, SwitchPreview, SwitchCounts } from '../../shared/arcSwitch'
import { switchCategories } from '../../shared/arcSwitch'
import { dict, records, string, unwrap } from '../../shared/arcFormat'
import {
  counts,
  fullSidebar,
  isLiveFolder,
  parseImport,
  readSidebar,
  type ImportItem,
  type ImportSpace,
  type Plan,
} from '../../shared/transfer'
import { readArcRoutes } from '../../shared/arcRoutes'
import { emptyTheme } from '../../shared/themes'
import { uid, MAX_FAVORITES } from '../../shared/workspace'
import { readArchivedTabs } from '../arcArchive'
import { preferences, preferenceLabels } from './preferences'
import { readCommandChoices } from '../commandChoices'
import { historyFailure, readHistorySource } from '../historySource'
import { SourceFolder, SwitchError, MB, label, directoryName } from './files'
import { localProfiles, profileInfo, readProfile } from './profiles'
import { readLayout, readShortcuts, arcMillis, itemKey } from './layout'
import { profileTables } from './chromium'
import { documentLinks } from './documents'
import { readBoosts, readCaptures } from './extras'

export interface Location {
  root: string
  standard: string
  preferences: string
  ticket: string
  setup: boolean
}
export type Progress = (item: Omit<SwitchProgress, 'ticket'>) => void

function sidebarInput(files: SourceFolder) {
  const raw = files.json(['StorableSidebar.json'], 96 * MB)
  const container = fullSidebar(dict(raw.sidebar ?? raw))
  const times = new Map<string, number>()
  const folders = new Set<string>()
  const result = files.optional('Arc sidebar', () => {
    if (!container.spaces) return
    const plan = readSidebar(raw, true)
    for (const row of records(container.items)) {
      const child = dict(row.data)
      const source = dict(unwrap(child.tab ?? child.splitView))
      const when = arcMillis(source.timeLastActiveAt ?? row.timeLastActiveAt) ?? arcMillis(row.createdAt)
      if (when) times.set(itemKey(string(row.id)), when)
      if (isLiveFolder(row)) folders.add(string(row.id))
    }
    return plan
  })
  const alternative =
    !result &&
    files.optional('Arc Markdown', () => {
      const contents = files.text(['Arc Data Export.md'], 24 * MB)
      return contents && parseImport(contents)
    })
  const plan: Plan = result || alternative || { source: 'Arc sidebar', spaces: [], skipped: 0 }
  if (plan.skipped) files.problem(plan.skipped + ' sidebar items could not be represented as web tabs.')
  if (folders.size)
    files.problem(
      folders.size +
        (folders.size === 1 ? ' Live Folder keeps its links.' : ' Live Folders keep their links.') +
        ' Review the public search before resuming GitHub updates.',
    )
  if (alternative)
    files.problem(
      'Only the Markdown export was available. It does not record Profiles, window layout or theme colors.',
    )
  return { plan, times }
}

function pagesOf(items: ImportItem[], dest: Set<string>) {
  for (const it of items) {
    if (it.type === 'tab') for (const page of it.pages) dest.add(page.url)
    else pagesOf(it.children, dest)
  }
}

function profileBookmarks(files: SourceFolder, directory: string) {
  return files.optional(directory + ' bookmarks', () => {
    const text = files.text(['User Data', directory, 'Bookmarks'], 48 * MB)
    if (!text) return
    const record = dict(JSON.parse(text))
    if (!record.roots) return
    const roots = Object.values(dict(record.roots))
    if (!roots.some((r) => Array.isArray(dict(r).children) && (dict(r).children as unknown[]).length))
      return
    const plan = parseImport(text)
    if (plan.source !== 'Bookmarks') return
    if (plan.skipped)
      files.problem(directory + ' · ' + plan.skipped + ' unsupported bookmark addresses were skipped.')
    return plan.spaces[0]
  })
}
export function readSource(where: Location, progress: Progress = () => {}) {
  const { root, setup, ticket } = where
  const files = new SourceFolder(root)
  progress({ stage: 'checking', label: 'Looking for Arc data', step: 0, total: 1 })
  const { plan, times } = sidebarInput(files)
  const names = localProfiles(files)
  const arc = profileInfo(files.json(['StorableProfiles.json']))
  const prefs = preferences(files, where)
  const { settings } = prefs
  const developer = files.json(['StorableDeveloperModeState.json'])
  const layout = readLayout(files.json(['StorableWindows.json']))
  if (layout.count > 20)
    files.problem(
      'Only the first 20 regular window layouts are supported. All Spaces will still be included.',
    )
  const keys = readShortcuts(files.json(['StorableKeyBindings.json']))
  if (keys.skipped) files.problem(keys.skipped + ' custom keyboard shortcuts weren’t recognized.')
  const archive = files.optional('Archived tabs', () => {
    const raw =
      files.text(['StorableArchiveItems.json'], 96 * MB) ?? files.text(['StorableArchive.json'], 96 * MB)
    if (!raw) return
    const items = dict(JSON.parse(raw)).items
    if (Array.isArray(items) && !items.length) return
    return readArchivedTabs(raw)
  })
  if (archive?.skipped) files.problem(archive.skipped + ' archive entries could not be transferred.')
  const routes = files.optional('Air Traffic Control', () => {
    const raw = files.text(['StorableLinkRouting.json'])
    return raw === undefined ? undefined : readArcRoutes(dict(JSON.parse(raw)))
  })
  if (routes?.skipped)
    files.problem(routes.skipped + ' unsupported link destinations or rules were skipped.')
  const commands = files.optional('Command Bar', () => {
    const body = files.text(['StorableCommandBarAdditionalRanking.json'], 64 * MB)
    return body === undefined ? undefined : readCommandChoices(body)
  })
  if (commands?.skipped)
    files.problem(commands.skipped + ' Command Bar entries were duplicates or unsupported.')
  const groups = new Map<string, ImportSpace[]>()
  const order = [...plan.spaces]
  for (const space of plan.spaces) {
    const key = space.profile || 'Default'
    if (!directoryName(key))
      throw new SwitchError(
        'A Space references an invalid Profile directory. Use the individual sidebar importer to recover its links.',
      )
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(space)
  }
  for (const key of new Set([...names.keys(), ...arc.keys()])) {
    if (!groups.has(key) && files.optional('Profile ' + key, () => files.knownProfile(key)))
      groups.set(key, [])
  }
  if (!groups.size)
    throw new SwitchError(
      'No Arc Profiles or Spaces were found. Choose the Arc folder containing StorableSidebar.json or User Data.',
    )
  if (groups.size > 100)
    throw new SwitchError('More than 100 Profiles were found. Choose a smaller copy of the Arc folder.')
  const ids = new Map([...groups.keys()].map((directory) => [directory, uid()]))
  const boosts = readBoosts(files, ids)
  const captures = readCaptures(files, ids)
  let step = 0
  const profiles = [...groups].map(([directory, spaces]) => {
    const id = ids.get(directory)!
    progress({ stage: 'scanning', label: directory, step: step++, total: groups.size })
    const original = arc.get(directory)
    const hours = prefs.hours.get(directory) ?? original?.hours ?? prefs.globalHours
    const profile = readProfile(files, directory, { ...original, hours }, developer)
    if (prefs.provider) {
      profile.changes.noteProvider = prefs.provider
      profile.count++
    }
    if (prefs.badging.length) {
      profile.changes.badgingDisabledHosts = prefs.badging
      profile.count += prefs.badging.length
    }
    if (prefs.pip.length) {
      const sites = (profile.changes.sites ??= {})
      for (const host of prefs.pip)
        for (const scheme of ['https://', 'http://']) {
          const site = (sites[scheme + host] ??= {})
          site.pictureInPicture = false
        }
      profile.count += prefs.pip.length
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
    const documents = documentLinks(files, spaces, id, directory)
    const bookmarks = profileBookmarks(files, directory)
    const urls = new Set<string>()
    if (bookmarks) pagesOf(bookmarks.pinned, urls)
    pagesOf(spaces[0].favorites, urls)
    for (const space of spaces) {
      pagesOf(space.pinned, urls)
      pagesOf(space.today, urls)
    }
    const tables = profileTables(files, directory, id, urls)
    const history = files.optional(directory + ' · History', () => {
      const path = files.path(['User Data', directory, 'History'])
      if (!path) return
      try {
        return readHistorySource(path)
      } catch (error) {
        throw new SwitchError(historyFailure(error))
      }
    })
    const choices = commands?.sources.find((s) => s.name === directory)?.choices ?? []
    const favorites = spaces[0].favorites.length
    if (favorites > MAX_FAVORITES)
      files.problem(
        name + ' · Favorites beyond the first ' + MAX_FAVORITES + ' will become pinned tabs.',
      )
    const summary: SwitchProfile = {
      id,
      directory,
      name,
      favorites,
      easels: documents.easels,
      notes: documents.noteCount,
      spaces: spaces.map((space) => {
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
      }),
      counts: {
        notes: documents.notes.size,
        profile: profile.count + tables.searches.length,
        bookmarks: bookmarks ? counts(bookmarks).links : 0,
        commands: choices.length,
        history: history?.preview.visits ?? 0,
        downloads: tables.downloads.length,
        icons: tables.icons.size,
        extensions: profile.extensions.length,
        boosts: boosts.filter((b) => b.profileId === id).length,
        media: captures.filter((c) => c.data.profileId === id).length,
      },
      history: history?.preview,
    }
    return {
      id,
      directory,
      name,
      spaces,
      bookmarks,
      documents,
      summary,
      choices,
      profile,
      tables,
      history,
    }
  })
  if (commands?.sources.some((s) => !groups.has(s.name)))
    files.problem('Some Command Bar choices did not match a Profile and were left out.')
  const shared: SwitchCounts = {
    archive: 0,
    routes: routes?.entries.length ?? 0,
    layout: layout.count ? 1 : 0,
    shortcuts: keys.labels.length,
    preferences: Object.keys(settings).length,
  }
  const defaults = switchCategories.flatMap(([k]) =>
    !setup && ['routes', 'preferences', 'shortcuts', 'layout'].includes(k) ? [] : [k],
  )
  const availableSpaces = new Map(
    profiles.flatMap((p) =>
      p.spaces.flatMap((s) => (s.arcSpaceId ? [[s.arcSpaceId, p.summary] as const] : [])),
    ),
  )
  const archiveGroups: SwitchPreview['archiveGroups'] = []
  for (const [index, s] of archive?.sources.entries() ?? []) {
    const owner = s.original ? availableSpaces.get(s.original) : undefined
    if (owner) owner.counts.archive = (owner.counts.archive ?? 0) + s.rows.length
    else {
      archiveGroups.push({ index, label: s.name, count: s.rows.length })
      shared.archive = (shared.archive ?? 0) + s.rows.length
    }
  }
  const preview: SwitchPreview = {
    ticket,
    archiveGroups,
    otherWindows: Math.max(0, layout.windows.length - 1),
    profiles: profiles.map((p) => p.summary),
    counts: shared,
    problems: files.problems,
    setup,
    settings: preferenceLabels(settings),
    shortcuts: keys.labels,
    defaults,
  }
  return { profiles, order, preview, archive, routes, settings, layout, times, keys, boosts, captures }
}
export type SourcePlan = ReturnType<typeof readSource>
