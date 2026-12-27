import type { ArcDocumentLink, ID, Note } from '../../shared/types'
import type { ImportSpace, ImportItem } from '../../shared/transfer'
import { documentSource } from '../../shared/documentLinks'
import { dict, unwrap, string, type Dict } from '../../shared/arcFormat'
import { MB, label, type SourceFolder } from './files'
import { arcMillis } from './layout'
import { profileDirectory } from './profiles'
import { readScratchpad } from './scratchpad'

function noteText(row: Dict) {
  for (const key of ['body', 'text', 'plainText', 'attributedString', 'content']) {
    const value = unwrap(row[key])
    const text = typeof value === 'string' ? value : dict(value).string
    if (typeof text === 'string' && text.length <= 1_000_000 && !text.includes('\0')) return text
  }
  return undefined
}

// Only documents referenced in the user's selected sidebar are eligible.
// An opaque ID can match an existing, regular file in this one directory.
// Paths, HTML, external image URLs and opaque archives are never used.
export function documentLinks(
  files: SourceFolder,
  spaces: ImportSpace[],
  profileId: ID,
  directory: string,
) {
  const links = new Map<ID, ArcDocumentLink>()
  const identities = new Map<string, ID>()
  function walk(items: ImportItem[]) {
    for (const item of items) {
      if (item.type === 'group') {
        walk(item.children)
        continue
      }
      for (const page of item.pages) {
        const ref = page.document
        if (!ref) continue
        const key = ref.source ? ref.type + '/' + ref.source : undefined
        const id = (key && identities.get(key)) || page.url.split('/').at(-1)!
        page.url = 'arc://' + ref.type + '/' + id
        if (key) identities.set(key, id)
        if (!links.has(id)) links.set(id, ref)
      }
    }
  }
  walk(spaces[0].favorites)
  for (const space of spaces) {
    walk(space.pinned)
    walk(space.today)
  }
  const notes = new Map<ID, Note>()
  let noteCount = 0,
    flattened = 0
  if ([...links.values()].some((d) => d.type === 'note')) {
    const path = 'StorableARCDocuments'
    const names = files.optional('Notes', () => files.filenames([path])) ?? []
    const paths = new Map<string, string | undefined>()
    for (const name of names) {
      const key = documentSource(name.replace(/\.json$/i, ''))
      if (key) paths.set(key, paths.has(key) ? undefined : name)
    }
    for (const [id, ref] of links) {
      if (ref.type !== 'note') continue
      noteCount++
      const name = ref.source && paths.get(ref.source)
      if (!name || notes.size >= 1000) continue
      const root = files.json([path, name], 2 * MB, 'Local Note')
      const row = dict(unwrap(root.document ?? root.arcDocument ?? root))
      const owners = [row.profile, row.profileID, root.profile, root.profileID]
      if (
        owners.some((owner) => {
          if (owner === undefined) return false
          const value = dict(unwrap(owner))
          if (
            Object.hasOwn(value, 'default') &&
            (value.default !== true || Object.hasOwn(value, 'custom'))
          )
            return true
          return profileDirectory(owner) !== directory
        })
      )
        continue
      const ids = [row.documentID, row.arcDocumentID, row.id]
      if (ids.some((id) => id !== undefined && documentSource(id) !== ref.source)) continue
      const data = dict(unwrap(row.data))
      const rich = readScratchpad(row)
      // A broken block graph must not load a stale cached body as a complete Note.
      if (!rich && (data.type === 'scratchpad' || Object.hasOwn(data, 'scratchpad'))) continue
      const body = rich?.body ?? noteText(row)
      if (body === undefined) continue
      if (rich?.omitted) flattened++
      notes.set(id, {
        type: 'note',
        profileId,
        id,
        title: label(string(row.title) || dict(row.title).value, 200) || ref.title,
        body,
        ...(rich && { formats: rich.formats }),
        ...(rich?.images && { images: rich.images }),
        updated:
          rich?.updated ||
          arcMillis(
            row.updatedAt ?? row.lastUpdatedAt ?? row.lastModified ?? row.createdDate ?? row.createdAt,
          ) ||
          Date.now(),
      })
    }
  }
  if (flattened)
    files.problem(
      directory +
        ' · ' +
        flattened +
        (flattened === 1 ? ' Note has' : ' Notes have') +
        ' unsupported formatting or attachments. Text and supported styles will be kept.',
    )
  if (noteCount > notes.size)
    files.problem(
      directory +
        ' · ' +
        (noteCount - notes.size) +
        ' Note links have no readable local text. The links keep their positions.',
    )
  const localFiles = [...links.values()].filter((d) => d.type === 'file').length
  if (localFiles)
    files.problem(
      directory +
        ' · ' +
        localFiles +
        (localFiles === 1 ? ' file link needs' : ' file links need') +
        ' your permission. Open each tab and choose its file.',
    )
  const easels = links.size - noteCount - localFiles
  if (easels)
    files.problem(
      directory +
        ' · Use Import Easels after switching to reconnect ' +
        easels +
        ' Easel ' +
        (easels === 1 ? 'link.' : 'links.'),
    )
  return { links, notes, easels, noteCount, localFiles }
}
