import { applyPatches, enablePatches } from 'immer'
import { matchedProfiles, type SwitchChoice, type NotePreview } from '../../shared/arcSwitch'
import { noteScope } from '../../shared/switchNotes'
import { uid } from '../../shared/workspace'
import { SwitchError } from './files'
import { prepareSwitch, type StagedSwitch } from './prepare'
import type { SourcePlan } from './source'
import type { NoteExport } from './noteExport'
import type { NotePlan } from './noteWorker'
import { notePatches, previewNotes } from './notePlan'

enablePatches()

export interface SwitchNotes {
  plan: NotePlan
  scope: string
  preview: NotePreview
}
const stale = 'These Note destinations changed. Review the export again.'

// Resolve the exact pinned, split and archived placements the switch
// would create. Only metadata and matching destinations leave the reader.
export function reviewSwitchNotes(source: SourcePlan, choice: SwitchChoice, files: NoteExport) {
  const { data, report } = prepareSwitch(source, choice)
  const owners = matchedProfiles(report).map((p) => p.id)
  if (!owners.length) throw new SwitchError('Choose a Profile before adding Notes.')
  const plan: NotePlan = {
    receipt: choice.ticket,
    profileId: owners[0],
    notes: files.notes,
    skipped: files.skipped,
  }
  const preview = previewNotes(data, owners, plan, uid())
  // No receiving Profile has been selected for an unmatched file yet.
  if (source.profiles.length > 1)
    for (const item of preview.items) if (item.target === plan.profileId) item.target = ''
  return { plan, scope: noteScope(choice), preview }
}

export function stageSwitchNotes(
  bundle: Pick<StagedSwitch, 'data' | 'report'>,
  choice: SwitchChoice,
  source?: SwitchNotes,
) {
  const selection = choice.noteExport
  if (!selection) return
  if (
    !source ||
    source.plan.receipt !== bundle.report.id ||
    source.scope !== noteScope(choice) ||
    source.preview.ticket !== selection.token
  )
    throw new SwitchError(stale)
  const dests = matchedProfiles(bundle.report)
  const { patches } = notePatches(
    bundle.data,
    dests.map((p) => p.id),
    source.plan,
    source.preview,
    selection.targets,
  )
  const links = new Map(source.preview.links.map((l) => [l.id, l.profileId]))
  const selected = new Map<string, number>()
  for (const id of selection.targets) {
    if (!id) continue
    const owner = links.get(id) ?? id
    selected.set(owner, (selected.get(owner) ?? 0) + 1)
  }
  bundle.data = applyPatches(bundle.data, patches)
  for (const dest of dests) {
    const count = selected.get(dest.id)
    if (!count) continue
    let imported = 0,
      attached = 0
    for (const patch of patches) {
      if (patch.op !== 'add' || patch.path[0] !== 'docs') continue
      const id = String(patch.path[1])
      if (bundle.data.docs[id]?.profileId !== dest.id) continue
      imported++
      if (links.get(id) === dest.id) attached++
    }
    dest.noteExport = { imported, attached, repeated: count - imported }
  }
}
