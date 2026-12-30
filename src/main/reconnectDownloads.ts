import { app, dialog } from 'electron'
import { basename, dirname, relative } from 'node:path'
import { randomUUID } from 'node:crypto'
import { FolderLimit } from './arcSwitch/downloadTree'
import type { DownloadCheck, DownloadChoice, DownloadResult } from '../shared/arcSwitch'
import { setImmediate } from 'node:timers/promises'
import type { Download } from '../shared/types'
import type { DownloadCursor } from '../shared/downloads'
import { downloadsDirectory } from './downloads'
import { setDownloadsDirectory } from './saveDirectory'
import { downloadKey } from './arcSwitch/downloadNames'
import { askApplication } from './browserQuestions'
import { broadcast, send, type WindowContext } from './windows'
import {
  disconnect,
  folderDownloads,
  linkable,
  matchesFile,
  reconnect,
  selectedDownload,
  type DownloadMatch,
} from './arcSwitch/downloadFiles'

interface Job {
  profileId: string
  plan?: NonNullable<Awaited<ReturnType<typeof folderDownloads>>> & {
    ticket: string
    destination: string
  }
}
const scans = new WeakMap<WindowContext, Job>()

function permitted(ctx: WindowContext, profileId: string) {
  return (
    ctx.options.mode === 'browser' &&
    ctx.shared === ctx.store &&
    !ctx.window.isDestroyed() &&
    !ctx.window.webContents.isDestroyed() &&
    ctx.store.data.profiles.some((p) => p.id === profileId)
  )
}

async function* records(ctx: WindowContext, profileId: string) {
  let before: DownloadCursor | undefined
  do {
    const page = ctx.library.downloadPage({ profiles: [profileId], query: '', before })
    yield* page.items
    before = page.next
    if (before) await setImmediate()
  } while (before && permitted(ctx, profileId))
}

function commit(ctx: WindowContext, changes: { before: Download; after: Download }[]) {
  const saved = ctx.library.updateArcFiles(changes)
  // Older history can be much larger than the 500-entry live shelf.
  // Refresh rows in place without treating them as new downloads.
  for (let i = 0; i < saved.length; i += 160)
    broadcast(ctx.store, 'downloadLinks', saved.slice(i, i + 160))
  return saved.length
}

async function apply(ctx: WindowContext, matches: DownloadMatch[], valid: () => boolean) {
  const changes: { before: Download; after: Download }[] = []
  for (const match of matches) {
    if (!valid()) return 0
    if (await matchesFile(match)) changes.push({ before: match.record, after: reconnect(match) })
  }
  return valid() && changes.length ? commit(ctx, changes) : 0
}

export function forgetArcFile(ctx: WindowContext, row: Download) {
  if (!row.arcDownload?.linked || !permitted(ctx, row.profileId)) return
  commit(ctx, [{ before: row, after: disconnect(row) }])
}

export async function locateArcFile(ctx: WindowContext, row: Download) {
  const alive = () => permitted(ctx, row.profileId)
  const valid = () => alive() && ctx.library.download(row.id)?.imported === true
  if (!linkable(row) || !valid()) return
  const picker = await dialog.showOpenDialog(ctx.window, {
    title: 'Locate Download',
    message:
      'Choose “' +
      row.name +
      '” on this computer.' +
      (row.arcDownload?.sha256
        ? ' If you renamed it, choose the same file with its original extension.'
        : ''),
    properties: ['openFile', 'noResolveAliases'],
    buttonLabel: 'Choose File',
  })
  if (picker.canceled || picker.filePaths.length !== 1 || !valid()) return
  const match = await selectedDownload(picker.filePaths[0], row, alive).catch(() => undefined)
  if (!valid()) return
  if (!match)
    throw Error(
      (row.arcDownload?.sha256
        ? 'Choose the unchanged original file with the same extension.'
        : 'Choose the unchanged original file with the same name and size.') +
        ' Links and executable files cannot be reconnected.',
    )
  if (match.proof === 'choice') {
    const { response } = await askApplication(ctx.window, {
      type: 'question',
      message: 'Reconnect “' + row.name + '”?',
      detail:
        'The name and size match. Arc did not save a checksum for this download, so its contents could not be verified. Only reconnect the original file.',
      buttons: ['Cancel', 'Reconnect File'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response !== 1 || !valid()) return
  }
  if (!(await apply(ctx, [match], valid)))
    throw Error('The file or download record changed. Choose it again.')
}

// Show the relative folder only for an actual match in an opted-in
// subfolder. Full paths and file identities stay in the browser process.
export async function reconnectDownloads(
  ctx: WindowContext,
  input: DownloadChoice,
): Promise<DownloadResult> {
  const profileId = input?.profileId
  const previous = scans.get(ctx)
  if (input?.op === 'cancel') {
    if (previous?.profileId === profileId) scans.delete(ctx)
    return null
  }
  if (!permitted(ctx, profileId)) return null
  if (input.op === 'link') {
    const plan = previous?.plan
    if (!plan || previous.profileId !== profileId || input.ticket !== plan.ticket) return null
    previous.plan = undefined
    const valid = () => scans.get(ctx) === previous && permitted(ctx, profileId)
    try {
      if (!Array.isArray(input.ids) || input.ids.length > plan.matches.length) return null
      const ids = new Set(input.ids)
      const selected = plan.matches.filter((m) => ids.has(m.record.id))
      if (ids.size !== selected.length) return null
      const linked = await apply(ctx, selected, valid)
      // Only a successful review can grant the separate, optional folder
      // choice. A changed folder or a newer Settings choice wins the race.
      let defaultSet = false
      if (
        input.setDefault === true &&
        linked &&
        valid() &&
        (await plan.current().catch(() => false)) &&
        valid() &&
        downloadsDirectory(ctx, profileId) === plan.destination
      ) {
        setDownloadsDirectory(ctx.library, profileId, plan.root)
        defaultSet = true
      }
      return valid() ? { stage: 'done', linked, remaining: plan.count - linked, defaultSet } : null
    } finally {
      if (scans.get(ctx) === previous) scans.delete(ctx)
    }
  }
  // A reloaded window can supersede an abandoned review. A scan or a
  // commit in progress still owns the window until it releases the job.
  if (input.op !== 'choose' || (previous && !previous.plan)) return null
  const job: Job = { profileId }
  scans.set(ctx, job)
  const valid = () => scans.get(ctx) === job && permitted(ctx, profileId)
  try {
    const destination = downloadsDirectory(ctx, profileId)
    const subfolders = input.subfolders === true
    const picker = await dialog.showOpenDialog(ctx.window, {
      title: 'Reconnect Downloads',
      message: subfolders
        ? 'Check this folder and its subfolders for downloads from Arc. Files stay where they are. Review matches before reconnecting.'
        : 'Choose a folder to compare its files with downloads from Arc. Only files at the top level will be checked.',
      defaultPath: app.getPath('downloads'),
      properties: ['openDirectory', 'noResolveAliases'],
      buttonLabel: 'Check Folder',
    })
    if (picker.canceled || picker.filePaths.length !== 1 || !valid()) return null
    const folder = picker.filePaths[0]
    let next = 0
    const report = (progress: DownloadCheck) => {
      const now = performance.now()
      if (now < next || !valid()) return
      next = now + 125
      send(ctx, 'downloadCheck', progress)
    }
    const plan = await folderDownloads(folder, records(ctx, profileId), valid, {
      subfolders,
      onFolder: (folders) => report({ profileId, folders }),
      onFile: (current, total, percent) => report({ profileId, current, total, percent }),
    })
    if (!plan || !valid()) return null
    if (!plan.matches.length) return { stage: 'done', linked: 0, remaining: plan.count }
    const ticket = randomUUID()
    const files = plan.matches.map(({ record, proof, path }) => {
      const name = downloadKey(basename(path))!
      const renamed = name !== downloadKey(record.name)
      const subfolder = subfolders && relative(plan.root, dirname(path))
      return {
        id: record.id,
        name: renamed ? name : record.name,
        ...(renamed && { originalName: record.name }),
        ...(subfolder && { subfolder }),
        bytes: record.bytes,
        verified: proof === 'content',
      }
    })
    job.plan = { ...plan, ticket, destination }
    return {
      stage: 'review',
      ticket,
      profileId,
      folder: basename(folder) || folder,
      files,
      ...(subfolders && { subfolders: plan.subfolders }),
    }
  } catch (error) {
    if (!valid()) return null
    if (error instanceof FolderLimit) return { stage: 'limit' }
    throw Error('Couldn’t check that folder. Choose a readable folder that contains the original files.')
  } finally {
    if (!job.plan && scans.get(ctx) === job) scans.delete(ctx)
  }
}
