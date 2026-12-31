import { searchProvider } from '../shared/urls'
import { dialog } from 'electron'
import { readReport } from './arcSwitch/receipts'
import { open } from 'node:fs/promises'
import type { BookmarkReply, BookmarkSnapshot } from '../shared/bookmarks'
import type { CommandPages, Requests } from '../shared/bridge'
import { exportBookmarkTree, parseImport } from '../shared/transfer'
import { saveFile } from './files'
import type { BookmarkModel } from './bookmarks'
import { broadcast, type WindowContext } from './windows'

const watched = new WeakSet<BookmarkModel>()
const undo = new WeakMap<
  BookmarkModel,
  { owner: number; snapshot: BookmarkSnapshot; icons?: Map<string, string> }
>()

function available(ctx: WindowContext, profileId: string) {
  const owner = ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)
  return (
    !ctx.window.isDestroyed() &&
    ['browser', 'blank'].includes(ctx.options.mode) &&
    owner?.profileId === profileId &&
    ctx.shared.data.profiles.some((p) => p.id === profileId)
  )
}

function active(ctx: WindowContext, profileId: string) {
  if (!available(ctx, profileId)) throw Error('Return to this Profile to manage its bookmarks.')
  return observe(ctx, profileId)
}

// The receipt may be reviewing a different Profile from the current
// Space. It can only request HTTPS origins for a Profile whose bookmarks
// it actually copied. It never has access to bookmark editing operations.
export function switchBookmarkSites(
  ctx: WindowContext,
  { ticket, profileId, revision }: Requests['switchBookmarkSites'][0],
): Requests['switchBookmarkSites'][1] {
  if (
    ctx.options.mode !== 'browser' ||
    ctx.store !== ctx.shared ||
    ctx.window.isDestroyed() ||
    !ticket ||
    typeof ticket !== 'string'
  )
    return
  const report = readReport(ctx.library, ctx.store.data, ticket)
  if (!report?.profiles.some((p) => p.id === profileId && (p.counts.bookmarks ?? 0) > 0)) return
  const model = observe(ctx, profileId)
  if (revision !== undefined) return { revision: model.revision }
  return { revision: model.revision, sites: model.signInOrigins() }
}

function observe(ctx: WindowContext, profileId: string) {
  const model = ctx.library.bookmarks.forProfile(profileId)
  if (!watched.has(model)) {
    watched.add(model)
    const store = ctx.shared
    model.watch((_, revision) => {
      undo.delete(model)
      broadcast(store, 'bookmarksChanged', { profileId, revision })
    })
  }
  return model
}

export async function commandPages(
  ctx: WindowContext,
  { profileId, query }: Requests['commandPages'][0],
): Promise<CommandPages> {
  if (typeof query !== 'string' || !query.trim() || !available(ctx, profileId)) return { history: [] }
  active(ctx, profileId)
  const template = () => {
    const profile = ctx.shared.data.profiles.find((p) => p.id === profileId)
    return profile && searchProvider(profile)?.template
  }
  const pages = await ctx.library.commandPages(ctx.window.id, profileId, query, template())
  if (!available(ctx, profileId)) return { history: [] }
  if (pages.searches && pages.searches.template !== template()) delete pages.searches
  return pages
}

async function choose(ctx: WindowContext) {
  const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window, {
    title: 'Import bookmarks',
    filters: [
      { name: 'Bookmarks HTML or JSON', extensions: ['html', 'htm', 'json'] },
      { name: 'All files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  })
  if (canceled || !filePaths.length) return
  const file = await open(filePaths[0], 'r')
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.size > 48 * 1024 * 1024)
      throw Error('Choose a bookmarks file up to 48 MB.')
    const plan = parseImport(await file.readFile('utf8'))
    if (plan.source !== 'Bookmarks') throw Error('Choose a bookmarks HTML or JSON file.')
    return plan
  } finally {
    await file.close()
  }
}

export async function manageBookmarks(
  ctx: WindowContext,
  { profileId, op }: Requests['bookmarks'][0],
): Promise<BookmarkReply> {
  const model = active(ctx, profileId)
  if (op.kind === 'read') return { snapshot: model.snapshot() }
  if (op.kind === 'icons') {
    if (!Array.isArray(op.ids) || !op.ids.length || op.ids.length > 192) return { icons: {} }
    const nodes = model.read('get', op.ids)
    const addresses = nodes.flatMap((node) => (node.url ? [node.url] : []))
    const saved = model.images(addresses)
    const visited = ctx.library.historyIcons(
      profileId,
      addresses.filter((url) => !saved.has(url)),
    )
    const icons: Record<string, string> = {}
    let size = 0
    for (const node of nodes) {
      if (!node.url) continue
      const value = saved.get(node.url) ?? visited.get(node.url)
      if (!value || value.length + size > 4 * 1024 * 1024) continue
      size += value.length
      icons[node.id] = value
    }
    return { icons }
  }
  if (op.kind === 'used') {
    model.used(op.id, op.url)
    ctx.library.bookmarkUsed(profileId, op.id)
    return {}
  }
  if (op.kind === 'export') {
    const data = exportBookmarkTree(model.snapshot().root, model.images())
    const saved = await saveFile(ctx, {
      name: 'bookmarks_' + new Date().toISOString().slice(0, 10).replaceAll('-', '_') + '.html',
      data,
    })
    return { canceled: !saved }
  }
  if (!Number.isSafeInteger(op.revision) || op.revision !== model.revision)
    throw Error('Bookmarks changed. Review the current selection and try again.')
  if (op.kind === 'undo') {
    const prior = undo.get(model)
    if (!prior || prior.owner !== ctx.window.id) throw Error('This change can no longer be undone.')
    model.restore(prior.snapshot, op.revision, prior.icons)
    return { snapshot: model.snapshot() }
  }
  const plan = op.kind === 'import' ? await choose(ctx) : undefined
  if (op.kind === 'import' && !plan) return { canceled: true }
  if (active(ctx, profileId) !== model) throw Error('The active Profile changed.')
  const before = model.snapshot()
  const icons =
    op.kind === 'import' ||
    (op.kind === 'arrange' && op.destination === null) ||
    (op.kind === 'edit' &&
      op.edits.some(
        (edit) => edit.kind === 'remove' || edit.kind === 'removeTree' || edit.kind === 'update',
      ))
      ? model.images()
      : undefined
  const result: BookmarkReply = {}
  if (op.kind === 'arrange') {
    model.arrange(op.ids, op.destination, op.revision, before)
    if (op.destination) result.changedIds = op.ids
  } else if (op.kind === 'edit') {
    const changed = model.batch(op.edits, op.revision)
    result.changedIds = changed.flatMap((n) => (n ? [n.id] : []))
  } else if (op.kind === 'copy') result.changedIds = model.copy(op.ids, op.destination, op.revision)
  else if (op.kind === 'sort') model.sort(op.parentId, op.revision)
  else if (plan) {
    result.imported = model.import(plan.spaces[0].pinned, { revision: op.revision })
    result.skipped = plan.skipped
  } else throw Error('Unsupported bookmark action.')
  if (model.revision !== before.revision) {
    const revision = model.revision
    undo.set(model, { owner: ctx.window.id, snapshot: before, icons })
    // Only the active toast can request undo. Release large import
    // snapshots even if the manager closes before there is another edit.
    setTimeout(() => {
      if (undo.get(model)?.snapshot.revision === revision - 1) undo.delete(model)
    }, 15000).unref()
  }
  return { ...result, snapshot: model.snapshot() }
}
