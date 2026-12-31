import type { ArcDocumentLink, Easel, ID } from '../../shared/types'
import { attachEasels } from '../../shared/documentLinks'
import { MAX_ARCHIVE, fitBoardImage, readCollection, type EaselInput } from '../../shared/easelArchive'
import {
  boardPictures,
  type BoardChoice,
  type BoardPreview,
  type EaselMatch,
} from '../../shared/switchEasels'
import type { StagedSwitch } from './prepare'
import { SwitchError } from './files'
import { localPNG } from './extras'

export type BoardSource = {
  ticket: ID
  preview: BoardPreview
  boards: Easel[]
  imageCount: number
}

type Owner = { id: ID; documents: { links: Map<ID, ArcDocumentLink>; archiveOnly: Set<ID> } }
const normalized = (title: string) => title.normalize('NFC').trim()

// The sidebar stays in the switch reader. Only return potential owners,
// never unrelated titles, local paths or links from another Profile.
export function reviewBoards(ticket: ID, profiles: Owner[], input: EaselInput) {
  const { documents, images, skipped, missingByBoard, flattened, recovered, imageBoards } =
    readCollection(input, '')
  const links = profiles.flatMap((p) =>
    [...p.documents.links].flatMap(([id, ref]) =>
      ref.type === 'easel' ? [{ ref, owner: p.id, archive: p.documents.archiveOnly.has(id) }] : [],
    ),
  )
  const preview: BoardPreview = {
    token: crypto.randomUUID(),
    skipped,
    flattened,
    documents: documents.map((doc) => {
      const title = normalized(doc.title)
      const unique =
        title &&
        title !== 'Untitled Easel' &&
        documents.filter((d) => normalized(d.title) === title).length === 1
      const duplicate =
        !!doc.arcSource && documents.some((d) => d !== doc && d.arcSource === doc.arcSource)
      // Two hints of the same kind already establish ambiguity. Cap
      // repetitive titles without dropping another Profile's candidates.
      const counts = new Map<string, number>()
      const matches: EaselMatch[] = []
      for (const { ref, owner, archive } of links) {
        const exact = !!doc.arcSource && ref.source === doc.arcSource
        if (!exact && !(unique && (!doc.arcSource || !ref.source) && normalized(ref.title) === title))
          continue
        const key = owner + ':' + archive + ':' + exact
        const count = counts.get(key) ?? 0
        if (count >= 2) continue
        counts.set(key, count + 1)
        matches.push({ owner, archive, byTitle: !exact })
      }
      const pictures = new Set<number>()
      for (const item of doc.objects) {
        for (const ref of [item.image, item.favicon, item.kind === 'image' ? item.href : undefined]) {
          if (ref?.startsWith('picture:')) pictures.add(Number(ref.slice(8)))
        }
      }
      return {
        title: doc.title,
        recovered: !!recovered?.includes(doc.id),
        ...(imageBoards?.includes(doc.id) && { imageOnly: true }),
        pictures: [...pictures],
        matches,
        duplicate,
        missing: missingByBoard?.[doc.id] ?? 0,
      }
    }),
  }
  const source: BoardSource = { ticket, preview, boards: documents, imageCount: images.length }
  return { source, images }
}

const revised = 'The Easels selection changed. Choose the export again to review it.'

// Called in the reader before publication. Board pixels join the same
// journal as Captures without creating extra entries in the Library.
export function stageBoards(
  bundle: Pick<StagedSwitch, 'data' | 'report' | 'boardAssets'>,
  source: BoardSource | undefined,
  selection?: BoardChoice,
) {
  const assets = new Map<ID, Uint8Array>()
  if (!selection) return assets
  const { report, data } = bundle
  if (!source || source.ticket !== report.id || source.preview.token !== selection.token)
    throw new SwitchError(revised)
  const { targets, pictures } = selection
  const allowed = new Set(report.profiles.filter((p) => !p.recovered).map((p) => p.id))
  if (
    !Array.isArray(targets) ||
    targets.length !== source.boards.length ||
    !targets.some(Boolean) ||
    targets.some((id) => id !== '' && !allowed.has(id)) ||
    !Array.isArray(pictures) ||
    pictures.length !== source.imageCount
  )
    throw new SwitchError(revised)
  const rows = source.preview.documents
  const used = boardPictures(rows, targets)
  const refs = new Map<string, string>()
  let total = 0
  for (const index of used) {
    const bytes = pictures[index]
    if (bytes === null) continue
    if (!(bytes instanceof Uint8Array) || !localPNG(bytes) || (total += bytes.length) > MAX_ARCHIVE)
      throw new SwitchError(
        'An Easel picture was too large or could not be read. Remove the export and import the boards separately.',
      )
    const key = crypto.randomUUID()
    refs.set('picture:' + index, 'arc-media://' + key)
    assets.set(key, bytes)
  }
  for (const dest of report.profiles) {
    const docs: Easel[] = []
    const titles = new Set<Easel>()
    const missing = new Set<number>()
    let recovered = 0,
      imageBoards = 0,
      unavailable = 0
    for (const [i, target] of targets.entries()) {
      if (target !== dest.id) continue
      const doc = structuredClone(source.boards[i])
      doc.profileId = dest.id
      for (const item of doc.objects) {
        if (item.kind === 'image') item.href = refs.get(item.href ?? '')
        if (item.image) item.image = refs.get(item.image)
        if (item.favicon) item.favicon = refs.get(item.favicon)
      }
      if (rows[i].imageOnly) {
        const bytes = pictures[rows[i].pictures[0]]
        if (!bytes || rows[i].pictures.length !== 1)
          throw new SwitchError(
            'An Easel image could not be opened. Leave it out or select another export.',
          )
        // Only use the normalized PNG from the sandbox, including any
        // change in dimensions from EXIF orientation or resizing.
        const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        fitBoardImage(doc, header.getUint32(16), header.getUint32(20))
        imageBoards++
      }
      // A filtered or reassigned batch cannot promote an ambiguous
      // name to a confirmed match, or supersede an exact identifier.
      const candidates = rows[i].matches
      if (!candidates.some((m) => !m.byTitle) && candidates.some((m) => m.owner === target))
        titles.add(doc)
      if (rows[i].recovered) recovered++
      unavailable += rows[i].missing
      for (const key of rows[i].pictures) if (!refs.has('picture:' + key)) missing.add(key)
      docs.push(doc)
    }
    if (!docs.length) continue
    const attached = attachEasels(data, dest.id, docs, titles)
    dest.easels = {
      imported: docs.length,
      attached,
      recovered,
      ...(imageBoards && { imageBoards }),
      missing: missing.size + unavailable,
    }
  }
  if (assets.size) bundle.boardAssets = [...assets.keys()]
  return assets
}
