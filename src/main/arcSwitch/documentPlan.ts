import type { Patch } from 'immer'
import type { ID, Workspace } from '../../shared/types'
import type { DocumentFilePreview } from '../../shared/arcSwitch'
import { remainingDocuments, selectedFileURL, visitDocumentTabs } from '../../shared/documentLinks'
import { localFile } from '../../shared/localFile'
import { selectFile } from '../fileReader'
import { SwitchError } from './files'

type Choice = NonNullable<Awaited<ReturnType<typeof selectFile>>>
export interface DocumentChoice {
  name: string
  choice?: Choice
}

const changed = 'A file or its destination changed. Choose the files again to review the new matches.'

// Finder can return decomposed accents while a saved URL uses composed
// characters. Preserve case, punctuation and spaces, even on a Mac with a
// case-insensitive volume. A name is a suggestion, never a path to visit.
const key = (name: string) => name.normalize('NFC')

export function matchDocumentFiles(data: Workspace, profileId: ID, picked: DocumentChoice[]) {
  const links = new Map<string, ReturnType<typeof remainingDocuments>[number] | null>()
  for (const link of remainingDocuments(data, profileId)) {
    if (link.type !== 'file' || data.docs[link.id]) continue
    const name = key(link.title)
    links.set(name, links.has(name) ? null : link)
  }
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const { name } of picked) {
    if (seen.has(key(name))) repeated.add(key(name))
    seen.add(key(name))
  }
  let skipped = 0,
    ambiguous = 0
  const files: DocumentFilePreview['files'] = []
  const choices = new Map<ID, Choice>()
  for (const { name, choice } of picked) {
    const link = links.get(key(name))
    if (link === undefined || !choice || choice.address.title !== name) skipped++
    else if (!link || repeated.has(key(name))) ambiguous++
    else {
      files.push({
        id: link.id,
        where: link.where,
        name,
        ...(link.pdfPage ? { pdfPage: link.pdfPage } : {}),
        ...(link.mediaTime ? { mediaTime: link.mediaTime } : {}),
      })
      choices.set(link.id, choice)
    }
  }
  return { files, choices, skipped, ambiguous }
}

export function selectedDocuments(preview: DocumentFilePreview, ids: ID[]) {
  if (!Array.isArray(ids) || !ids.length || ids.length > preview.files.length)
    throw new SwitchError('Choose files from this review.')
  const unique = new Set(ids)
  const rows = preview.files.filter(({ id }) => unique.has(id))
  if (rows.length !== ids.length) throw new SwitchError('Choose each file only once from this review.')
  return rows
}

// A renewed grant is valid only for the selected file. Replacing a file
// with another of the same name must send the user back to the picker.
export async function verifyDocumentChoice(choice: Choice) {
  const now = await selectFile(choice.file.path).catch(() => undefined)
  if (!now || now.file.identity !== choice.file.identity || now.address.title !== choice.address.title)
    throw new SwitchError(changed)
}

// Re-resolve the selected rows on the latest sidebar after checking the
// files. A second window can remove or rename a pin during that check.
export function documentPatches(
  data: Workspace,
  profileId: ID,
  picked: DocumentChoice[],
  rows: DocumentFilePreview['files'],
) {
  const profile = data.profiles.findIndex((p) => p.id === profileId)
  if (profile < 0 || !rows.length) throw new SwitchError(changed)
  const matches = matchDocumentFiles(data, profileId, picked)
  const current = new Map(matches.files.map((row) => [row.id, row]))
  const byLink = new Map<string, Choice>()
  const patches: Patch[] = []
  for (const row of rows) {
    const file = matches.choices.get(row.id)
    const link = current.get(row.id)
    const pending = data.profiles[profile].pendingDocuments?.[row.id]
    if (
      !pending ||
      !link ||
      link.pdfPage !== row.pdfPage ||
      link.mediaTime?.startMs !== row.mediaTime?.startMs ||
      link.mediaTime?.endMs !== row.mediaTime?.endMs ||
      link.where !== row.where ||
      link.name !== row.name ||
      !file ||
      !localFile(file.address.url)
    )
      throw new SwitchError(changed)
    byLink.set('arc://file/' + row.id, {
      ...file,
      address: { ...file.address, url: selectedFileURL(pending, file.address) },
    })
    patches.push({ op: 'remove', path: ['profiles', profile, 'pendingDocuments', row.id] })
  }
  if (byLink.size !== rows.length) throw new SwitchError(changed)
  // One pass covers every pane, the home of a navigated pin, Favorites
  // shared by Spaces, and archived copies. Leave other Profiles alone.
  visitDocumentTabs(data, profileId, (tab, _where, archive) => {
    for (let i = 0; i < tab.pages.length; i++) {
      const page = tab.pages[i]
      for (const entry of [page, page.home]) {
        const match = entry && byLink.get(entry.url)
        if (!match) continue
        const base = archive === undefined ? ['items', tab.id] : ['archive', archive, 'tab']
        base.push('pages', i)
        if (entry === page.home) base.push('home')
        for (const k of ['url', 'title'] as const)
          patches.push({ op: 'replace', path: [...base, k], value: match.address[k] })
      }
    }
  })
  return { patches, files: [...byLink.values()].map(({ file }) => file) }
}
