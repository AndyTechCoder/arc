import type { ArchivePlan } from '../arcArchive'
import { webURL } from '../../shared/webURL'
import { archiveReviewSize, type ArchiveReviewItem, type SwitchPreview } from '../../shared/arcSwitch'
import { label } from './files'

type Row = ArchivePlan['sources'][number]['rows'][number]
type Tab = Exclude<Row, { folder: string }>

function site(page: Tab) {
  const url = webURL(page.url.replace(/^view-source:/, ''))
  if (url) return label(url.host, 260)
  switch (page.document?.type) {
    case 'file':
      return 'Local file'
    case 'easel':
      return 'Easel'
    case 'note':
      return 'Note'
    default:
      return 'Browser page'
  }
}

function reviewRow(row: Row): ArchiveReviewItem {
  // Do not turn a fallback URL or path into a title, including for a
  // local file. Only the site and type are needed to identify the group.
  const title = label(row.name || ('folder' in row ? '' : row.title))
  const name = /:\/\/|[\\/]|\?|#/.test(title) ? '' : title
  if ('folder' in row) return { title: name || 'Folder', detail: 'Folder', when: row.when }
  const panes = row.split?.panes
  const detail = panes ? panes.map(site).join(' · ') : site(row)
  return {
    title: name || (panes ? 'Split View' : detail),
    detail,
    when: row.when,
  }
}

// Only the groups that need a destination have a review action. The response
// contains no source identifiers or handles to the original files.
export function reviewArchiveGroup(
  plan: { preview: Pick<SwitchPreview, 'archiveGroups'>; archive?: ArchivePlan },
  group: number,
  offset: number,
): ArchiveReviewItem[] {
  if (
    !Number.isSafeInteger(group) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !plan.preview.archiveGroups.some((g) => g.index === group)
  )
    return []
  const rows = plan.archive?.sources[group]?.rows
  return rows ? rows.slice(offset, offset + archiveReviewSize).map(reviewRow) : []
}
