import { parentPort, workerData } from 'node:worker_threads'
import { reviewArchiveGroup } from './archiveReview'
import { reviewPinVisits } from './tabVisits'
import { reviewBoosts } from './extras'
import { readNoteFiles } from './noteExport'
import { reviewSwitchNotes, stageSwitchNotes, type SwitchNotes } from './switchNotes'
import type { EaselInput } from '../../shared/easelArchive'
import { reviewBoards, stageBoards, type BoardSource } from './easels'
import type {
  SwitchChoice,
  SwitchProgress,
  SwitchPreview,
  SwitchReviewRequest,
  SwitchReviewResult,
} from '../../shared/arcSwitch'
import type { ImportedVisit, VisitReferral } from '../../shared/historyImport'
import { SwitchError } from './files'
import { readSource, type Location, type SourcePlan } from './source'
import { prepareSwitch, selectedSource, type StagedSwitch } from './prepare'

export type SwitchInput =
  | 'next'
  | { choice: SwitchChoice }
  | { sidebar: string; ticket: string }
  | { archive: string; ticket: string }
  | { windows: string; ticket: string }
  | {
      review: string
      request:
        | SwitchReviewRequest
        | { op: 'reviewEasels'; ticket: string; input: EaselInput }
        | {
            op: 'reviewNoteExport'
            ticket: string
            choice: SwitchChoice
            refresh?: string
            paths?: string[]
          }
    }
export type SwitchMessage =
  | { progress: Omit<SwitchProgress, 'ticket'> }
  | { preview: SwitchPreview }
  | { unchanged: string }
  | { review: string; result: SwitchReviewResult | { stage: 'error'; message: string } }
  | { error: string }
  | { bundle: StagedSwitch; links: number }
  | { rows: ImportedVisit[]; profile: string }
  | { referrals: VisitReferral[]; profile: string }
  | { picture: string; bytes: Uint8Array }
  | { complete: true; webData: Map<string, string> }

const port = parentPort!
const post = (message: SwitchMessage) => port.postMessage(message)
function fail(error: unknown) {
  post({
    error:
      error instanceof SwitchError
        ? error.message
        : 'Couldn’t read this copy of Arc. Check that the folder is complete and Arc is closed.',
  })
}
function* sequence(
  plan: SourcePlan,
  choice: SwitchChoice,
  boards?: BoardSource,
  notes?: SwitchNotes,
): Generator<SwitchMessage> {
  const profiles = selectedSource(plan, choice)
  const bundle = prepareSwitch(plan, choice)
  const pictures = stageBoards(bundle, boards, choice.easels)
  stageSwitchNotes(bundle, choice, notes)
  const links = choice.categories.includes('history')
    ? profiles.reduce((sum, p) => sum + (p.history?.preview.links ?? 0), 0)
    : 0
  yield { bundle, links }
  for (const [picture, bytes] of pictures) yield { picture, bytes }
  if (choice.categories.includes('history')) {
    for (const p of profiles) {
      if (!p.history) continue
      let rows: ImportedVisit[] = [],
        chars = 0,
        addresses = 0
      const icons = choice.categories.includes('icons') ? p.tables.icons : undefined
      for (const row of p.history.rows(icons)) {
        // The reader groups times by URL. Most of the index work is per
        // address, so cap those separately to keep the browser responsive
        // for Profiles with hundreds of thousands of distinct pages.
        if (row.url !== rows.at(-1)?.url) addresses++
        rows.push(row)
        chars += row.url.length + row.title.length + (row.favicon?.length ?? 0)
        if (rows.length >= 288 || addresses >= 96 || chars >= 128 * 1024) {
          yield { rows, profile: p.id }
          rows = []
          chars = 0
          addresses = 0
        }
      }
      if (rows.length) yield { rows, profile: p.id }
      for (const referrals of p.history.referrals()) yield { referrals, profile: p.id }
    }
  }
  if (choice.categories.includes('media')) {
    const selected = new Set(bundle.data.media.map((image) => image.id))
    for (const item of plan.captures) {
      if (selected.has(item.data.id)) yield { picture: item.data.id, bytes: item.bytes }
    }
  }
  const webData = new Map<string, string>()
  for (const p of profiles) if (p.webDataStamp) webData.set(p.directory, p.webDataStamp)
  yield { complete: true, webData }
}

// Keep the scan and the immutable preview in this isolated worker. A single
// batch can be in flight, even if an import runs for several minutes.
try {
  const location = workerData as Location
  const report = (progress: Omit<SwitchProgress, 'ticket'>) => post({ progress })
  let plan = readSource(location, report)
  let stream: Generator<SwitchMessage> | undefined
  let boards: BoardSource | undefined
  let notes: SwitchNotes | undefined
  port.on('message', async (input: SwitchInput) => {
    if (input !== 'next' && 'review' in input) {
      const { review, request } = input
      const available = !stream && request.ticket === plan.preview.ticket
      if (request.op === 'reviewNoteExport') {
        try {
          if (!available || request.choice.ticket !== request.ticket)
            throw new SwitchError('Review the current switch first.')
          const files = request.refresh
            ? notes?.preview.ticket === request.refresh
              ? notes.plan
              : undefined
            : request.paths && (await readNoteFiles(request.paths))
          if (!files || stream || request.ticket !== plan.preview.ticket)
            throw new SwitchError('Choose this Notes export again.')
          notes = reviewSwitchNotes(plan, request.choice, files)
          return post({ review, result: { stage: 'noteExportPreview', preview: notes.preview } })
        } catch (e) {
          return post({
            review,
            result: {
              stage: 'error',
              message:
                e instanceof SwitchError
                  ? e.message
                  : 'Couldn’t read this Notes export. Choose Notes ZIPs or individual files.',
            },
          })
        }
      }
      if (request.op === 'reviewEasels') {
        try {
          if (!available) throw new SwitchError('Review the current switch first.')
          const { source, images } = reviewBoards(request.ticket, plan.profiles, request.input)
          boards = source
          return post({ review, result: { stage: 'boardPreview', preview: source.preview, images } })
        } catch (e) {
          return post({
            review,
            result: {
              stage: 'error',
              message:
                e instanceof SwitchError
                  ? e.message
                  : 'Couldn’t read this Easels export. Choose a ZIP, folder or individual board.',
            },
          })
        }
      }
      if (request.op === 'boostScripts' || request.op === 'boostCSS') {
        const items = available ? reviewBoosts(plan[request.op], request.profileId, request.offset) : []
        return post({ review, result: { stage: request.op, items } })
      }
      if (request.op === 'archivePage') {
        const items = available ? reviewArchiveGroup(plan, request.group, request.offset) : []
        return post({ review, result: { stage: 'archivePage', items } })
      }
      const row = available && plan.profiles.find((p) => p.id === request.profileId)
      const visits = row ? reviewPinVisits(row.pinVisits, request.offset) : []
      return post({ review, result: { stage: 'pinVisits', visits } })
    }
    if (input !== 'next' && ('sidebar' in input || 'archive' in input || 'windows' in input)) {
      // Only a version offered in this scan can be selected. Keep the
      // other selections fixed, even after an automatic sidebar recovery.
      const { preview } = plan
      if ('windows' in input) {
        if (
          stream ||
          !preview.windowVersions ||
          (input.windows !== 'current' && !preview.windowVersions.some((v) => v.name === input.windows))
        )
          return post({ unchanged: 'Choose a window layout from this folder.' })
      } else if ('archive' in input) {
        if (
          stream ||
          !preview.archiveVersions ||
          (input.archive !== 'current' && !preview.archiveVersions.some((v) => v.name === input.archive))
        )
          return post({ unchanged: 'Choose an Archive from this folder.' })
      } else if (stream || !preview.sidebarVersions?.some((s) => s.name === input.sidebar))
        return post({ unchanged: 'Choose a sidebar from this folder.' })
      const preferredSidebar = 'sidebar' in input ? input.sidebar : preview.sidebarFile
      const preferredWindows =
        'windows' in input
          ? input.windows === 'current'
            ? undefined
            : input.windows
          : preview.windowBackup?.name
      const preferredArchive =
        'archive' in input
          ? input.archive === 'current'
            ? undefined
            : input.archive
          : preview.archiveBackup?.name
      try {
        const next = readSource(
          { ...location, preferredSidebar, preferredArchive, preferredWindows, ticket: input.ticket },
          report,
        )
        plan = next
        boards = undefined
        notes = undefined
        post({ preview: plan.preview })
      } catch (error) {
        post({
          unchanged:
            error instanceof SwitchError
              ? error.message
              : 'Couldn’t read this version. The previous preview is still selected.',
        })
      }
      return
    }
    try {
      if (input !== 'next' && !stream) stream = sequence(plan, input.choice, boards, notes)
      const message = stream?.next()
      if (message && !message.done) post(message.value)
    } catch (error) {
      fail(error)
    }
  })
  post({ preview: plan.preview })
} catch (error) {
  fail(error)
}
