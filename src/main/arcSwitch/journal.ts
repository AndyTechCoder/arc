import { join } from 'node:path'
import { existsSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs'
import type { WorkspaceStore, LibraryDB } from '../storage'
import { pageFormats } from '../../shared/pageFormats'
import type { SwitchReport } from '../../shared/arcSwitch'
import type { ImportedVisit, VisitReferral } from '../../shared/historyImport'
import { availableSettings } from '../maxPolicy'
import { combine, isStarter, type StagedSwitch } from './prepare'
import { SwitchError } from './files'
import { navigationSnapshot } from '../navigation'
import { localPNG } from './extras'

const pending = 'arc-switch-staging'
import { rememberSwitch } from './receipts'
import { restoreBookmarkPages } from './bookmarkPages'
export { readReport } from './receipts'
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
type Pending = { profiles: string[]; assets: string[]; report?: SwitchReport; hiddenPaths?: string[] }

async function discardUnused(home: string, store: WorkspaceStore, library: LibraryDB, marker: Pending) {
  const owners = new Set(store.data.profiles.map((p) => p.id))
  const unseen = marker.profiles.filter((id) => uuid.test(id) && !owners.has(id))
  const assets = new Set(store.data.media.map((v) => v.id))
  for (const doc of Object.values(store.data.docs)) {
    if (doc.type !== 'easel') continue
    for (const o of doc.objects) {
      for (const ref of [o.href, o.image, o.favicon])
        if (ref?.startsWith('arc-media://')) assets.add(ref.slice('arc-media://'.length))
    }
  }
  for (const id of unseen) library.discardStagedData(id)
  for (const id of marker.assets) {
    if (!uuid.test(id) || assets.has(id)) continue
    const path = join(home, 'Captures', id + '.png')
    if (existsSync(path)) unlinkSync(path)
  }
  // The remaining visits are scoped to unpublished Profile IDs. Keep the
  // journal until the last batch so another interruption is recoverable.
  for (const id of unseen)
    await library.discardStagedHistory(id, () => !store.data.profiles.some((p) => p.id === id))
  library.put(pending, null)
}

const recovering = new WeakMap<LibraryDB, Promise<void>>()

export function switchRecovery(library: LibraryDB) {
  return recovering.get(library)
}

// New Profile IDs have no visible owners until the atomic Sidebar.json
// rename. A crash before it discards only those IDs. A crash after it
// preserves their visits and completes the receipt on the next launch.
export function recoverSwitch(home: string, store: WorkspaceStore, library: LibraryDB): Promise<void> {
  const running = switchRecovery(library)
  if (running) return running
  const task = recover().finally(() => recovering.delete(library))
  recovering.set(library, task)
  return task

  async function recover() {
    const marker = library.get<Pending | null>(pending, null)
    if (!marker) return
    const owners = new Set(store.data.profiles.map((p) => p.id))
    if (marker.report && marker.profiles.every((id) => owners.has(id))) {
      rememberSwitch(library, marker.report, marker.hiddenPaths)
      library.put(pending, null)
    } else await discardUnused(home, store, library, marker)
  }
}

export class SwitchTransaction {
  private active = false
  private marker: Pending
  private visits = new Map<string, number>()
  private assets = new Set<string>()
  constructor(
    private home: string,
    private store: WorkspaceStore,
    private library: LibraryDB,
    readonly bundle: StagedSwitch,
  ) {
    const { data } = bundle
    const profiles = data.profiles.map((p) => p.id)
    const assets = [...data.media.map((v) => v.id), ...(bundle.boardAssets ?? [])]
    if (
      !profiles.length ||
      new Set(assets).size !== assets.length ||
      !store.backups ||
      profiles.some((id) => !uuid.test(id) || store.data.profiles.some((p) => p.id === id)) ||
      assets.some((id) => !uuid.test(id) || existsSync(join(home, 'Captures', id + '.png'))) ||
      library.get(pending, null)
    )
      throw new SwitchError('A previous switch needs to finish. Reopen Arc Rebuilt and try again.')
    this.marker = { profiles, assets }
    library.put(pending, this.marker)
    this.active = true
  }

  stage(profileId: string, rows: ImportedVisit[]) {
    if (!this.active || !this.marker.profiles.includes(profileId))
      throw new Error('Invalid destination.')
    const n = this.library.visits.merge(profileId, rows)
    this.visits.set(profileId, (this.visits.get(profileId) ?? 0) + n)
  }
  stageReferrals(profileId: string, pairs: VisitReferral[]) {
    if (!this.active || !this.marker.profiles.includes(profileId) || !this.visits.has(profileId))
      throw new Error('Invalid destination.')
    if (this.library.visits.mergeReferrals(profileId, pairs) !== pairs.length)
      throw new SwitchError('Some visits could not be connected. The import has been rolled back.')
  }
  picture(id: string, bytes: Uint8Array) {
    if (!this.active || !this.marker.assets.includes(id) || this.assets.has(id) || !localPNG(bytes))
      throw new Error('Invalid image.')
    const dir = join(this.home, 'Captures')
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    writeFileSync(join(dir, id + '.png'), bytes, { mode: 0o600, flag: 'wx' })
    this.assets.add(id)
  }
  finish(registerLittle?: (enabled: boolean) => boolean) {
    if (!this.active) throw new Error('Switch was closed.')
    const { store, library, bundle } = this
    const { report, choices, actions, downloads, navigation } = bundle
    // An exact count check catches interrupted streams, not just failures
    // reported by the reader. A short copy never becomes an empty Profile.
    for (const p of report.profiles) {
      if (!this.marker.profiles.includes(p.id)) throw new SwitchError('Invalid destination Profile.')
      if ((p.counts.history ?? 0) !== (this.visits.get(p.id) ?? 0))
        throw new SwitchError('Some visits were missing. The import has been rolled back.')
    }
    if (this.marker.assets.length !== this.assets.size)
      throw new SwitchError('A capture could not be saved.')
    if (
      [...actions.keys(), ...choices.keys()].some((id) => !this.marker.profiles.includes(id)) ||
      report.profiles.some(
        (p) =>
          (p.counts.actionUsage ?? 0) !== (actions.get(p.id)?.length ?? 0) ||
          (p.counts.commands ?? 0) !== (choices.get(p.id)?.length ?? 0),
      )
    )
      throw new SwitchError('The Command Bar copy was incomplete. The import has been rolled back.')
    if (choices.size || actions.size) library.importChoices(choices, actions)
    if (downloads.length) library.stageDownloads(downloads)
    // Only durable pages go to the Library. The remaining lists must
    // belong to actual pages in their own temporary window.
    let temporaryPages = 0
    for (const { blank, pendingNavigation } of bundle.blankWindows) {
      for (const tab of blank.tabs)
        for (const page of tab.pages) {
          const row = pendingNavigation.get(page.id)
          if (
            row &&
            row.page === page.id &&
            row.profile === blank.profileId &&
            this.marker.profiles.includes(row.profile) &&
            row.url === page.url &&
            navigationSnapshot(row.stack, row.url)
          )
            temporaryPages++
        }
    }
    if (
      navigation.length + temporaryPages !== (report.counts.navigation ?? 0) ||
      temporaryPages !== bundle.blankWindows.reduce((sum, w) => sum + w.pendingNavigation.size, 0) ||
      navigation.some((n) => !this.marker.profiles.includes(n.profile))
    )
      throw new SwitchError(
        'The Back and Forward lists were incomplete. The import has been rolled back.',
      )
    if (navigation.length) library.stageNavigation(navigation)
    const { littleSites } = bundle
    if (littleSites.size) {
      if ([...littleSites.keys()].some((id) => !this.marker.profiles.includes(id)))
        throw new SwitchError('Unknown Little Arc Profile.')
      const added = library.stageLittleSites(littleSites)
      let kept = 0
      for (const profile of report.profiles) {
        const count = added.get(profile.id) ?? 0
        if (count) profile.littleSiteCount = count
        kept += (littleSites.get(profile.id)?.length ?? 0) - count
      }
      if (kept) report.skipped.push('Existing Little Arc Profile choices kept · ' + kept)
    }
    const articles = bundle.readingList
    const total = [...articles.values()].reduce((sum, list) => sum + list.length, 0)
    if (
      total !== (report.counts.readingList ?? 0) ||
      [...articles.keys()].some((id) => !this.marker.profiles.includes(id))
    )
      throw new SwitchError('The Reading List copy was incomplete. The import has been rolled back.')
    for (const profile of report.profiles) {
      const rows = articles.get(profile.id)
      if ((rows?.length ?? 0) !== (profile.counts.readingList ?? 0))
        throw new SwitchError('The Reading List copy was incomplete. The import has been rolled back.')
      if (rows) library.readingList.import(profile.id, rows)
      const collection = bundle.bookmarks.get(profile.id)
      if (collection || profile.counts.bookmarks) {
        if (!collection || !this.marker.profiles.includes(profile.id))
          throw new SwitchError('The bookmark copy was incomplete. The import has been rolled back.')
        library.bookmarks.forProfile(profile.id).import(collection.items, {
          revision: 0,
          expectedItems: profile.counts.bookmarks ?? 0,
          icons: collection.icons,
          onFolder: (source, id) => restoreBookmarkPages(collection, source, id),
        })
      }
      if (profile.saveFormat) {
        const index = pageFormats.indexOf(profile.saveFormat)
        if (index < 0 || !this.marker.profiles.includes(profile.id))
          throw new SwitchError('Invalid webpage format. The import has been rolled back.')
        library.put('webpage-format-' + profile.id, index)
      }
      // Apply mutes before the Profile's first Session can start a worker.
      // clearProfile removes them on rollback or Profile deletion.
      const muted = profile.extensions.filter((item) => item.notificationsOff).map((item) => item.id)
      if (muted.length) library.put('extension-notifications-' + profile.id, muted)
      // A receipt also links directly to the store. Retain the warning for
      // that path independently of which receipt is open.
      const limited = profile.extensions.filter((item) => item.limitedSites).map((item) => item.id)
      if (limited.length) library.put('extension-site-limits-' + profile.id, limited)
      const actions = profile.extensions.filter((item) => item.openPanel)
      if (actions.length)
        library.put(
          'panel-action-' + profile.id,
          Object.fromEntries(actions.map((item) => [item.id, true])),
        )
    }
    const revision = store.revision
    const next = combine(store.data, { ...bundle, settings: availableSettings(bundle.settings) })
    if (!store.flush())
      throw new SwitchError('Couldn’t save your existing sidebar. Check available disk space.')
    // The example Profile disappears on first launch. Rebind the three
    // starter pages to the replacement Profile so the normal restore
    // screen can resolve them without reviving a removed Profile.
    const before = store.data
    const starter = bundle.setup && isStarter(before)
    const profileId = next.profiles[0].id
    const checkpoint = starter
      ? {
          ...before,
          spaces: before.spaces.map((space) => ({ ...space, profileId })),
          profiles: [{ ...before.profiles[0], id: profileId }],
        }
      : before
    const backup = store.backups!.save(checkpoint, 'manual')
    if (!backup)
      throw new SwitchError('Couldn’t save the sidebar backup. Your current sidebar is unchanged.')
    report.backup = backup
    // A global shortcut is a machine resource, separate from the sidebar.
    // Bind only after the backup, and undo the binding if publication fails.
    const changed = before.settings.globalLittle !== next.settings.globalLittle
    const registered = changed && registerLittle?.(next.settings.globalLittle)
    if (changed && !registered) {
      next.settings.globalLittle = before.settings.globalLittle
      report.skipped.push('The Little Arc shortcut could not be changed. Check its key in Settings.')
      if (report.counts.preferences) report.counts.preferences--
    }
    try {
      this.marker.report = report
      this.marker.hiddenPaths = bundle.hiddenPaths
      library.put(pending, this.marker)
      store.publishSwitch(next, revision)
    } catch (error) {
      if (registered) registerLittle?.(before.settings.globalLittle)
      throw error
    }
    this.active = false
    try {
      rememberSwitch(library, report, bundle.hiddenPaths)
      library.put(pending, null)
    } catch {
      // The durable marker still contains the report.
    }
    return report
  }
  async cancel() {
    if (!this.active) return
    this.active = false
    await discardUnused(this.home, this.store, this.library, this.marker)
  }
}
