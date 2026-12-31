import { dialog } from 'electron'
import {
  matchedProfiles,
  type NoteRequest,
  type NotePreview,
  type SwitchResult,
} from '../../shared/arcSwitch'
import { importPreview } from '../importPreview'
import { broadcast, type WindowContext } from '../windows'
import { SwitchError } from './files'
import { readReport } from './receipts'
import { previewNotes, notePatches } from './notePlan'
import type { NoteResult, NoteSource } from './noteWorker'

const invalid = 'Choose your Arc Notes ZIP or HTML, Markdown and plain text files again.'
const previews = importPreview<NoteResult & { preview?: NotePreview }, NoteSource>(
  'note-import',
  invalid,
)
const cancelled: SwitchResult = { stage: 'cancelled' }

// Opening a missing pin confirms a single selected file and its Profile.
// This worker is independent of any open batch review in the same window.
const single = importPreview<NoteResult, NoteSource>('note-import', invalid)
export async function linkedHTMLNote(
  ctx: WindowContext,
  path: string,
  profileId: string,
  receipt: string,
) {
  const { ticket, plan } = await single.read(ctx, { profileId, receipt, paths: [path] })
  try {
    if ('error' in plan || plan.notes.length !== 1) throw new SwitchError(invalid)
    const { body, formats, images } = plan.notes[0]
    return { stage: 'note' as const, body, formats, images }
  } finally {
    single.cancel(ctx, ticket)
  }
}

export async function chooseNoteExport(window: WindowContext['window']) {
  const { filePaths: paths, canceled } = await dialog.showOpenDialog(window, {
    title: 'Import Notes',
    buttonLabel: 'Review Notes',
    message:
      'Choose an Arc Notes ZIP or select HTML, Markdown and plain text files. You can review each Note before importing.',
    properties: ['openFile', 'multiSelections', 'noResolveAliases'],
    filters: [{ name: 'Notes', extensions: ['zip', 'md', 'markdown', 'txt', 'html', 'htm'] }],
  })
  return canceled || !paths.length || window.isDestroyed() ? undefined : paths
}

export async function switchNotes(ctx: WindowContext, action: NoteRequest): Promise<SwitchResult> {
  const { window, store } = ctx
  function owners(receipt: string) {
    const report = readReport(ctx.library, store.data, receipt)
    if (!report || report.id !== receipt) throw new SwitchError('Choose this switch report again.')
    return matchedProfiles(report).map((profile) => profile.id)
  }
  try {
    if (action.op === 'cancelNotes') {
      if (typeof action.ticket === 'string') previews.cancel(ctx, action.ticket)
      return cancelled
    }
    if (!window.isFocused()) throw new SwitchError('Return to the switch report to import Notes.')
    if (action.op === 'reviewNotes') {
      const { ticket: receipt, profileId } = action
      if (!owners(receipt).includes(profileId)) throw new SwitchError('Choose an imported Profile.')
      const paths = await chooseNoteExport(window)
      if (!paths) return cancelled
      const { ticket, plan } = await previews.read(ctx, { receipt, profileId, paths })
      try {
        if ('error' in plan) throw new SwitchError(plan.error)
        plan.preview = previewNotes(store.data, owners(receipt), plan, ticket)
        return { stage: 'notes', preview: plan.preview }
      } catch (e) {
        previews.cancel(ctx, ticket)
        throw e
      }
    }
    const pending = previews.find(ctx, action.ticket)
    const plan = pending?.plan
    if (!pending || !plan || 'error' in plan || !plan.preview)
      throw new SwitchError('This preview expired. Choose your Notes again.')
    const { data, revision } = store.snapshot()
    const { patches, ...result } = notePatches(
      data,
      owners(plan.receipt),
      plan,
      plan.preview,
      action.targets,
    )
    if (patches.length) {
      if (store.commit(revision, patches))
        throw new SwitchError('Couldn’t save these Notes. Review the export again.')
      broadcast(store, 'patch', { revision: store.revision, patches })
    }
    pending.dispose()
    return { stage: 'notesImported', ...result }
  } catch (error) {
    return { stage: 'error', message: error instanceof SwitchError ? error.message : invalid }
  }
}
