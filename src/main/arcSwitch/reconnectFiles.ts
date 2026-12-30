import { dialog } from 'electron'
import { basename } from 'node:path'
import {
  matchedProfiles,
  type DocumentFileRequest,
  type DocumentFilePreview,
  type SwitchResult,
} from '../../shared/arcSwitch'
import { fileExtensions, selectFile } from '../fileReader'
import { previewStore } from '../importPreview'
import { broadcast, type WindowContext } from '../windows'
import { SwitchError, label } from './files'
import { readReport } from './receipts'
import {
  type DocumentChoice,
  documentPatches,
  matchDocumentFiles,
  selectedDocuments,
  verifyDocumentChoice,
} from './documentPlan'

const previews = previewStore<{
  receipt: string
  picked: DocumentChoice[]
  preview: DocumentFilePreview
}>()
const cancelled: SwitchResult = { stage: 'cancelled' }
const expired = 'This review expired. Choose the files again.'

export async function switchDocuments(
  ctx: WindowContext,
  action: DocumentFileRequest,
): Promise<SwitchResult> {
  const { window, store, library } = ctx
  if (action.op === 'cancelDocuments') {
    if (typeof action.ticket === 'string') previews.cancel(ctx, action.ticket)
    return cancelled
  }
  const { profileId } = action
  function owner(receipt: string) {
    const report = readReport(library, store.data, receipt)
    if (!report || report.id !== receipt || !matchedProfiles(report).some((p) => p.id === profileId))
      throw new SwitchError('Choose this Profile in its switch report again.')
    const profile = store.data.profiles.find((p) => p.id === profileId)
    if (!profile) throw new SwitchError('Choose an imported Profile.')
    return profile
  }
  try {
    if (window.isDestroyed() || !window.isFocused())
      throw new SwitchError('Return to the switch report to reconnect files.')
    if (action.op === 'reviewDocuments') {
      const receipt = action.ticket
      const profile = owner(receipt)
      const pending = previews.begin(ctx)
      try {
        const { filePaths, canceled } = await dialog.showOpenDialog(window, {
          title: 'Reconnect Local Files',
          buttonLabel: 'Review Files',
          message:
            'Select the original documents for ' +
            label(profile.name) +
            '. You can review matching filenames before reconnecting them.',
          properties: ['openFile', 'multiSelections', 'noResolveAliases'],
          filters: [{ name: 'Browser Documents', extensions: fileExtensions }],
        })
        if (canceled || !filePaths.length) return cancelled
        const picked: DocumentChoice[] = []
        // Bound outstanding filesystem work. Only inspect the exact files
        // returned by the native picker, never a path from the sidebar.
        for (let i = 0; i < filePaths.length; i += 32) {
          if (previews.find(ctx, pending.ticket) !== pending) return cancelled
          const group = await Promise.all(
            filePaths.slice(i, i + 32).map(async (path) => ({
              name: basename(path),
              choice: await selectFile(path).catch(() => undefined),
            })),
          )
          picked.push(...group)
        }
        if (previews.find(ctx, pending.ticket) !== pending) return cancelled
        owner(receipt)
        const { files, ambiguous, skipped } = matchDocumentFiles(store.data, profileId, picked)
        const preview = { ticket: pending.ticket, profileId, files, ambiguous, skipped }
        if (files.length) pending.plan = { receipt, picked, preview }
        return { stage: 'documents', preview }
      } finally {
        if (!pending.plan) pending.dispose()
      }
    }
    const pending = previews.find(ctx, action.ticket)
    const plan = pending?.plan
    if (!pending || !plan || plan.preview.profileId !== profileId) throw new SwitchError(expired)
    try {
      const rows = selectedDocuments(plan.preview, action.ids)
      owner(plan.receipt)
      const { choices } = matchDocumentFiles(store.data, profileId, plan.picked)
      for (let i = 0; i < rows.length; i += 32) {
        if (previews.find(ctx, action.ticket) !== pending) return cancelled
        await Promise.all(
          rows.slice(i, i + 32).map(({ id }) => {
            const choice = choices.get(id)
            if (!choice) throw new SwitchError('A link changed. Choose the files again.')
            return verifyDocumentChoice(choice)
          }),
        )
      }
      if (previews.find(ctx, action.ticket) !== pending || !window.isFocused()) return cancelled
      owner(plan.receipt)
      const { data, revision } = store.snapshot()
      const { files, patches } = documentPatches(data, profileId, plan.picked, rows)
      library.rememberDocuments(profileId, files)
      if (store.commit(revision, patches)) {
        library.forgetDocuments(profileId, files)
        throw new SwitchError('The sidebar changed. Review the files again.')
      }
      broadcast(store, 'patch', { revision: store.revision, patches })
      return { stage: 'documentsLinked', linked: files.length }
    } finally {
      pending.dispose()
    }
  } catch (error) {
    return {
      stage: 'error',
      message:
        error instanceof SwitchError
          ? error.message
          : 'Couldn’t reconnect these files. Choose the original documents again.',
    }
  }
}
