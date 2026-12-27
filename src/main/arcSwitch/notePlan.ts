import type { Patch } from 'immer'
import type { ID, Note, Workspace } from '../../shared/types'
import type { NotePreview } from '../../shared/arcSwitch'
import { remainingDocuments } from '../../shared/documentLinks'
import { uid } from '../../shared/workspace'
import { SwitchError } from './files'
import type { NotePlan } from './noteWorker'

type Link = NotePreview['links'][number]
const changed = 'A Note or its destination changed. Review the export again.'
const key = (title: string) => title.normalize('NFC').trim()

// Only the receiving Profiles are eligible. Look at live links, including
// pinned home addresses and archived splits, not orphaned pending records.
function index(data: Workspace, owners: ID[]) {
  const links = new Map<string, Link[]>()
  const saved = new Map<string, Map<string, Set<ID>>>()
  function remember(title: string, body: string, profileId: ID) {
    const name = key(title)
    let texts = saved.get(name)
    if (!texts) saved.set(name, (texts = new Map()))
    let profiles = texts.get(body)
    if (!profiles) texts.set(body, (profiles = new Set()))
    profiles.add(profileId)
  }
  for (const profileId of owners)
    for (const { id, title, type, where } of remainingDocuments(data, profileId)) {
      if (type !== 'note' || data.docs[id]) continue
      const name = key(title)
      let group = links.get(name)
      if (!group) links.set(name, (group = []))
      group.push({ id, title: name, profileId, where })
    }
  for (const doc of Object.values(data.docs))
    if (doc.type === 'note' && owners.includes(doc.profileId))
      remember(doc.title, doc.body, doc.profileId)
  return { links, saved, remember }
}

// A title is only a suggestion. The exported text has no Arc Profile ID.
// For ambiguous names, show the individual candidate links and leave the
// choice blank. Never send text, local paths or unrelated links to review.
export function previewNotes(data: Workspace, owners: ID[], plan: NotePlan, ticket: ID): NotePreview {
  if (!owners.includes(plan.profileId)) throw new SwitchError(changed)
  const { links, saved } = index(data, owners)
  const names = new Map<string, number>()
  for (const note of plan.notes) {
    const name = key(note.title)
    names.set(name, (names.get(name) ?? 0) + 1)
  }
  return {
    ticket,
    profileId: plan.profileId,
    skipped: plan.skipped,
    links: [...names.keys()].flatMap((name) => links.get(name) ?? []),
    items: plan.notes.map(({ name, title, body }) => {
      const normalized = key(title)
      const candidates = links.get(normalized) ?? []
      const repeated = !!saved.get(normalized)?.has(body)
      const ambiguous =
        names.get(normalized)! > 1 ||
        candidates.length > 1 ||
        (candidates.length > 0 && normalized === 'Untitled Note')
      return {
        name,
        title,
        length: body.length,
        repeated,
        ambiguous,
        target: repeated || ambiguous ? '' : (candidates[0]?.id ?? plan.profileId),
      }
    }),
  }
}

// Revalidate every choice before issuing a single workspace edit. In-place
// reconnection keeps the original arc://note address in every occurrence.
export function notePatches(
  data: Workspace,
  owners: ID[],
  plan: NotePlan,
  preview: NotePreview,
  targets: ID[],
) {
  if (!Array.isArray(targets) || targets.length !== plan.notes.length || !targets.some(Boolean))
    throw new SwitchError('Choose a destination for at least one Note.')
  const { links, saved, remember } = index(data, owners)
  const offered = new Map(preview.links.map((link) => [link.id, link]))
  const used = new Set<ID>()
  const patches: Patch[] = []
  let attached = 0
  let added = 0
  let repeated = 0
  const updated = Date.now()
  for (const [i, { title, body }] of plan.notes.entries()) {
    const target = targets[i]
    if (target === '') continue
    const name = key(title)
    const link = offered.get(target)
    const profileId = link?.profileId ?? target
    const profile = data.profiles.findIndex((p) => p.id === profileId)
    if (profile < 0 || !owners.includes(profileId)) throw new SwitchError(changed)
    if (link) {
      if (
        link.title !== name ||
        !links
          .get(name)
          ?.some(
            (item) => item.id === target && item.profileId === profileId && item.where === link.where,
          )
      )
        throw new SwitchError(changed)
      if (used.has(target)) throw new SwitchError('Choose a different sidebar link for each Note.')
      used.add(target)
    }
    if (saved.get(name)?.get(body)?.has(profileId)) {
      repeated++
      continue
    }
    remember(title, body, profileId)
    const id = link?.id ?? uid()
    if (link) {
      patches.push({ op: 'remove', path: ['profiles', profile, 'pendingDocuments', id] })
      attached++
    }
    const note: Note = { id, type: 'note', title, body, updated, profileId }
    patches.push({ op: 'add', path: ['docs', id], value: note })
    added++
  }
  return { patches, added, attached, repeated }
}
