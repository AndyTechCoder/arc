import { dialog } from 'electron'
import { open } from 'node:fs/promises'
import type { BookmarkReply, BookmarkSnapshot } from '../shared/bookmarks'
import type { Requests } from '../shared/bridge'
import { exportBookmarkTree, parseImport } from '../shared/transfer'
import { saveFile } from './files'
import type { BookmarkModel } from './bookmarks'
import { broadcast, type WindowContext } from './windows'

const watched = new WeakSet<BookmarkModel>()
const undo = new WeakMap<BookmarkModel, { owner: number; snapshot: BookmarkSnapshot }>()

function active(ctx: WindowContext, profileId: string) {
  const owner = ctx.store.data.spaces.find((s) => s.id === ctx.state.spaceId)
  if (
    ctx.window.isDestroyed() ||
    !['browser', 'blank'].includes(ctx.options.mode) ||
    owner?.profileId !== profileId ||
    !ctx.shared.data.profiles.some((p) => p.id === profileId)
  )
    throw Error('Return to this Profile to manage its bookmarks.')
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
  if (op.kind === 'used') {
    model.used(op.id, op.url)
    return {}
  }
  if (op.kind === 'export') {
    const data = exportBookmarkTree(model.snapshot().root)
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
    model.restore(prior.snapshot, op.revision)
    return { snapshot: model.snapshot() }
  }
  const plan = op.kind === 'import' ? await choose(ctx) : undefined
  if (op.kind === 'import' && !plan) return { canceled: true }
  if (active(ctx, profileId) !== model) throw Error('The active Profile changed.')
  const before = model.snapshot()
  const result: BookmarkReply = {}
  if (op.kind === 'edit') {
    const changed = model.batch(op.edits, op.revision)
    result.changedIds = changed.flatMap((n) => (n ? [n.id] : []))
  } else if (op.kind === 'copy') result.changedIds = model.copy(op.ids, op.destination, op.revision)
  else if (op.kind === 'sort') model.sort(op.parentId, op.revision)
  else if (plan) {
    result.imported = model.import(plan.spaces[0].pinned, undefined, op.revision)
    result.skipped = plan.skipped
  } else throw Error('Unsupported bookmark action.')
  if (model.revision !== before.revision) {
    const revision = model.revision
    undo.set(model, { owner: ctx.window.id, snapshot: before })
    // Only the active toast can request undo. Release large import
    // snapshots even if the manager closes before there is another edit.
    setTimeout(() => {
      if (undo.get(model)?.snapshot.revision === revision - 1) undo.delete(model)
    }, 15000).unref()
  }
  return { ...result, snapshot: model.snapshot() }
}
