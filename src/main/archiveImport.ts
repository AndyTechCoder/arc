import type { ArchivePreview, Requests } from '../shared/bridge'
import { archivePatches } from '../shared/archivePatches'
import { mergeArchive, archiveSourceSummary, type ArchivePlan } from './arcArchive'
import { importPreview } from './importPreview'
import { broadcast, type WindowContext } from './windows'

const previews = importPreview<ArchivePlan>(
  'archive-import',
  'Choose a StorableArchiveItems.json file with archived web tabs.',
)
export const cancelArchiveImport = previews.cancel

export async function previewArchive(ctx: WindowContext, data: Buffer): Promise<ArchivePreview> {
  if (ctx.options.mode !== 'browser') throw Error('Use a regular window to import archived tabs.')
  const { ticket, plan } = await previews.read(ctx, data)
  return { ticket, sources: plan.sources.map(archiveSourceSummary), skipped: plan.skipped }
}

export function importArchive(ctx: WindowContext, { ticket, targets }: Requests['importArchive'][0]) {
  const pending = previews.find(ctx, ticket)
  if (!pending?.plan) throw Error('This preview expired. Choose the archive file again.')
  const store = ctx.store
  const { data, revision } = store.snapshot()
  const { archive, archiveFolders, ...result } = mergeArchive(data, pending.plan, targets)
  if (result.added) {
    const patches = archivePatches(data, { ...data, archive }, [
      { op: 'replace', path: ['archive'], value: archive },
    ])
    if (archiveFolders && archiveFolders !== data.archiveFolders)
      patches.push({
        op: data.archiveFolders ? 'replace' : 'add',
        path: ['archiveFolders'],
        value: archiveFolders,
      })
    if (store.commit(revision, patches))
      throw Error('The Archive changed. Review the destinations again.')
    broadcast(store, 'patch', { revision: store.revision, patches })
  }
  pending.dispose()
  return result
}
