import { app, dialog, nativeImage, screen } from 'electron'
import { join } from 'node:path'
import { openEasels } from '../easelFiles'
import { EaselSelectionError } from '../easelSource'
import type { WindowOptions } from '../../shared/bridge'
import { restoreFrame, type Reopening } from '../windowSession'
import { canFocusChild } from '../desktopFrame'
import { matchedProfiles, type SwitchWindow } from '../../shared/arcSwitch'
import { Worker } from 'node:worker_threads'
import { selectFile, fileExtensions } from '../fileReader'
import { reviewSwitchSync } from '../sync/service'
import type { Patch } from 'immer'
import { uid } from '../../shared/workspace'
import { openImportedManager } from '../savedDataWindow'
import { unchangedWebData } from './webData'
import { appKit } from '../appKit'
import { broadcast, send, type WindowContext } from '../windows'
import type { WorkspaceStore } from '../storage'
import type {
  SwitchChoice,
  SwitchVersionAction,
  SwitchProgress,
  SwitchRequest,
  SwitchResult,
  SwitchReviewRequest,
} from '../../shared/arcSwitch'
import type { Workspace } from '../../shared/types'
import type { SwitchMessage, SwitchInput } from './worker'
import type { Location } from './source'
import { receipts } from './receipts'
import { readReport, switchRecovery, SwitchTransaction } from './journal'
import { SourceFolder, SwitchError, readRegular, MB, label } from './files'
import { isStarter, type StagedSwitch } from './prepare'
import { availableSettings } from '../maxPolicy'
import { reviewExtension } from './storeExtension'
import { switchDocuments } from './reconnectFiles'
import { chooseNoteExport, switchNotes, linkedHTMLNote } from './notes'

type Open = (options: WindowOptions, state: Reopening) => WindowContext

function otherWindows(
  ctx: WindowContext,
  frames: SwitchWindow[],
  blanks: StagedSwitch['blankWindows'],
  open: Open,
) {
  if ((frames.length < 2 && !blanks.length) || ctx.window.isDestroyed()) return
  const { x, y, width, height } = ctx.window.getNormalBounds()
  const displays = screen.getAllDisplays().map((d) => d.workArea)
  const prefs = ctx.store.data.settings
  const first = frames[0]
  const shared = new Set(first ? [first.selection[first.spaceId]] : [])
  const extra: (SwitchWindow & Pick<Reopening, 'blank'> & Pick<WindowContext, 'pendingNavigation'>)[] = [
    ...frames.slice(1),
    ...blanks,
  ]
  for (const [i, w] of extra.entries()) {
    const offset = 22 * (i + 1)
    const frame = restoreFrame({ x: x + offset, y: y + offset, width, height }, displays)
    if (!frame) continue
    const active = w.blank ? w.blank.active : (w.selection[w.spaceId] ?? null)
    const restored = open(
      w.blank
        ? { mode: 'blank', profileId: w.blank.profileId }
        : { mode: 'browser', spaceId: w.spaceId },
      {
        blank: w.blank,
        inactive: true,
        stayOnTop: w.stayOnTop,
        spaceId: w.spaceId,
        selected: w.selection,
        selectedPanes: w.selectedPanes,
        active,
        sharedTab: !!active && shared.has(active),
        frame,
        maximized: false,
        minimized: false,
        fullscreen: false,
        layout: {
          sidebarWidth: prefs.sidebarWidth,
          sidebarHidden: prefs.sidebarHidden,
          toolbar: prefs.toolbar,
          collapsed: {},
          folders: {},
          ...w.layout,
        },
      },
    )
    if (w.pendingNavigation?.size) restored.pendingNavigation = w.pendingNavigation
    // showInactive can still put a restored window above the receipt.
    // Wait for the native show event to finish. On X11 a managed window
    // needs an activation request to raise its frame, even when focused.
    if (!w.stayOnTop)
      restored.window.once('show', () => {
        setImmediate(() => {
          const front = ctx.window
          if (!canFocusChild(front) || !front.isVisible() || front.isMinimized()) return
          if (process.platform === 'linux') front.show()
          else front.moveTop()
        })
      })
    shared.add(active)
  }
}
const jobs = new WeakMap<WorkspaceStore, Job>()
// Keep only the most recent picker location and only in this process.
// A switch receipt must not store absolute paths to a user's backup.
const lastSource = new WeakMap<
  WorkspaceStore,
  { ticket: string; root: string; webData: Map<string, string> }
>()
const unavailable = 'Choose the Arc folder again. This preview is no longer available.'
const error = (message: string): SwitchResult => ({ stage: 'error', message })
const cancelled: SwitchResult = { stage: 'cancelled' }
const quitArc =
  'Quit Arc with ⌘Q before choosing its live folder. You can also pick a closed backup copy.'
class Job {
  closing?: Promise<void>
  private timer?: NodeJS.Timeout
  private worker?: Worker
  private done?: (result: SwitchResult) => void
  private tx?: SwitchTransaction
  private sync?: ReturnType<typeof reviewSwitchSync>
  private share = false
  private state: 'chosen' | 'scanning' | 'comparing' | 'preview' | 'copying' | 'closed' = 'chosen'
  private copied = 0
  private total = 0
  private lastUpdate = 0
  private lastCopyLabel = ''
  constructor(
    readonly ctx: WindowContext,
    readonly location: Location,
    private refresh: () => void,
    private open: Open,
    private reserveLittle: import('../littleShortcut').ReserveLittle,
  ) {
    jobs.set(ctx.store, this)
    ctx.window.once('closed', this.cancel)
    ctx.window.webContents.once('render-process-gone', this.cancel)
    this.expire()
  }
  private expire(ms = 120_000) {
    clearTimeout(this.timer)
    this.timer = setTimeout(() => this.finish(error(unavailable)), ms)
    this.timer.unref()
  }
  private live() {
    return (
      this.state !== 'closed' &&
      jobs.get(this.ctx.store) === this &&
      !this.ctx.window.isDestroyed() &&
      !this.ctx.window.webContents.isDestroyed()
    )
  }
  private finish(result: SwitchResult) {
    if (this.state === 'closed') return this.closing
    this.state = 'closed'
    this.closePageRequest()
    clearTimeout(this.timer)
    const { window, store } = this.ctx
    if (!window.isDestroyed()) {
      window.off('closed', this.cancel)
      if (!window.webContents.isDestroyed()) window.webContents.off('render-process-gone', this.cancel)
    }
    void this.worker?.terminate()
    const release = (answer: SwitchResult) => {
      if (jobs.get(store) === this) jobs.delete(store)
      this.reply(answer)
    }
    if (!this.tx) return release(result)
    this.closing = this.tx.cancel().then(
      () => release(result),
      () =>
        release(error('The switch stopped. Reopen Arc Rebuilt to finish cleaning up the staged copy.')),
    )
    this.tx = undefined
    return this.closing
  }
  private reply(result: SwitchResult) {
    const resolve = this.done
    this.done = undefined
    resolve?.(result)
  }
  cancel = () => this.finish(cancelled)
  inspect() {
    if (!this.live() || this.state !== 'chosen') return error(unavailable)
    this.state = 'scanning'
    this.worker = new Worker(join(__dirname, 'arc-switch.cjs'), {
      name: 'arc-switch',
      workerData: this.location,
      resourceLimits: { maxOldGenerationSizeMb: 1200 },
    })
    const fail = () =>
      this.finish(
        error('Couldn’t read this Arc folder. Make sure Arc is closed and the copy is complete.'),
      )
    this.worker.once('error', fail)
    this.worker.once('exit', fail)
    this.worker.on('message', this.receive)
    this.worker.unref()
    return new Promise<SwitchResult>((resolve) => {
      this.done = resolve
    })
  }
  private pageRequest?: { id: string; resolve: (result: SwitchResult) => void }
  private exportRequest?: { id: string; resolve: (result: SwitchResult) => void }
  private closePageRequest(keepExport = false) {
    this.pageRequest?.resolve(cancelled)
    this.pageRequest = undefined
    if (!keepExport) {
      this.exportRequest?.resolve(cancelled)
      this.exportRequest = undefined
    }
  }
  async reviewExport(action: Extract<SwitchRequest, { op: 'reviewEasels' | 'reviewNoteExport' }>) {
    const { ticket } = action
    const current = () => this.live() && this.state === 'preview' && this.location.ticket === ticket
    if (!current() || this.exportRequest) return error(unavailable)
    this.expire(15 * 60_000)
    try {
      // The window only sends the choice and previous preview token.
      // File paths must come from this window's native chooser.
      let request: Extract<SwitchInput, { review: string }>['request']
      if (action.op === 'reviewEasels') {
        const input = await openEasels(this.ctx)
        if (!input) return cancelled
        request = { op: action.op, ticket, input }
      } else {
        const { choice, refresh } = action
        if (choice?.ticket !== ticket) return error(unavailable)
        const paths = refresh ? undefined : await chooseNoteExport(this.ctx.window)
        if (!refresh && !paths) return cancelled
        request = { op: action.op, ticket, choice, refresh, paths }
      }
      if (!current() || !this.worker || this.exportRequest) return error(unavailable)
      const id = uid()
      this.expire(15 * 60_000)
      this.worker.postMessage({ review: id, request } satisfies SwitchInput)
      return new Promise<SwitchResult>((resolve) => {
        this.exportRequest = { id, resolve }
      })
    } catch (e) {
      if (e instanceof EaselSelectionError) return error(e.message)
      return error('Couldn’t open this export. Check the selection and try again.')
    }
  }
  reviewPage(action: SwitchReviewRequest) {
    const { op, offset } = action
    if (
      !this.live() ||
      this.state !== 'preview' ||
      !this.worker ||
      (op !== 'archivePage'
        ? typeof action.profileId !== 'string'
        : !Number.isSafeInteger(action.group) || action.group < 0) ||
      !Number.isSafeInteger(offset) ||
      offset < 0
    )
      return error(unavailable)
    this.closePageRequest(true)
    const id = uid()
    this.expire(15 * 60_000)
    const ticket = this.location.ticket
    const request =
      op !== 'archivePage'
        ? ({ op, profileId: action.profileId, offset, ticket } as const)
        : ({ op, group: action.group, offset, ticket } as const)
    this.worker.postMessage({ review: id, request } satisfies SwitchInput)
    return new Promise<SwitchResult>((resolve) => {
      this.pageRequest = { id, resolve }
    })
  }
  compare(name: string, action: SwitchVersionAction) {
    if (
      !this.live() ||
      this.state !== 'preview' ||
      !this.worker ||
      !name ||
      typeof name !== 'string' ||
      name.length > 255
    )
      return error(unavailable)
    this.closePageRequest()
    this.state = 'comparing'
    this.expire()
    const ticket = uid()
    this.worker.postMessage(
      (action === 'archiveVersion'
        ? { archive: name, ticket }
        : action === 'windowVersion'
          ? { windows: name, ticket }
          : { sidebar: name, ticket }) satisfies SwitchInput,
    )
    return new Promise<SwitchResult>((resolve) => {
      this.done = resolve
    })
  }
  apply(choice: SwitchChoice) {
    if (!this.live() || this.state !== 'preview' || !this.worker) return error(unavailable)
    this.share = choice.keepSync === true && !!this.sync?.enabled
    this.closePageRequest()
    this.state = 'copying'
    this.expire()
    this.worker.postMessage({ choice } satisfies SwitchInput)
    return new Promise<SwitchResult>((resolve) => {
      this.done = resolve
    })
  }
  private progress(p: Omit<SwitchProgress, 'ticket'>) {
    send(this.ctx, 'switchProgress', { ticket: this.location.ticket, ...p })
  }
  private next() {
    setImmediate(() => {
      if (this.live()) this.worker?.postMessage('next')
    })
  }
  private receive = async (message: SwitchMessage) => {
    if (!this.live()) return
    try {
      if ('error' in message) return this.finish(error(message.error))
      if ('review' in message) {
        if (this.exportRequest?.id === message.review && this.state === 'preview') {
          this.exportRequest.resolve(message.result)
          this.exportRequest = undefined
          return
        }
        const request = this.pageRequest
        if (request && request.id === message.review && this.state === 'preview') {
          this.pageRequest = undefined
          request.resolve(message.result)
        }
        return
      }
      if ('progress' in message) {
        this.expire()
        this.progress(message.progress)
        return
      }
      const { store, library } = this.ctx
      if ('unchanged' in message && this.state === 'comparing') {
        this.state = 'preview'
        this.expire(15 * 60_000)
        this.reply({ stage: 'unchanged', message: message.unchanged })
        return
      }
      if ('preview' in message && (this.state === 'scanning' || this.state === 'comparing')) {
        const optional = message.preview.optional
        if (optional) optional.values = availableSettings(optional.values)
        this.location.ticket = message.preview.ticket
        this.state = 'preview'
        this.expire(15 * 60_000)
        this.sync = reviewSwitchSync(store)
        message.preview.syncEnabled = this.sync?.enabled
        const prior = receipts(library, store.data).flatMap(matchedProfiles)
        for (const row of message.preview.profiles) {
          row.previousProfileId = prior.find(
            (p) => p.directory === row.directory && (p.sourceName ?? p.name) === row.name,
          )?.id
        }
        this.reply({ stage: 'review', preview: message.preview })
        return
      }
      if (this.state !== 'copying') throw new Error()
      if ('bundle' in message) {
        if (this.tx) throw new Error()
        // Reading another folder can overlap launch recovery. A new copy
        // must never replace the journal while old rows are being removed.
        const recovery = switchRecovery(library)
        if (recovery) {
          this.progress({
            stage: 'copying',
            label: 'Finishing cleanup from your previous switch…',
            step: 0,
            total: 0,
          })
          try {
            await recovery
          } catch {
            throw new SwitchError('An earlier switch needs cleanup. Reopen Arc Rebuilt and try again.')
          }
          if (!this.live()) return
          this.expire()
        }
        this.tx = new SwitchTransaction(app.getPath('userData'), store, library, message.bundle)
        this.total =
          (message.bundle.report.counts.history ?? 0) +
          message.links +
          message.bundle.data.media.length +
          (message.bundle.boardAssets?.length ?? 0)
        this.next()
        return
      }
      if (!this.tx) throw new Error()
      if ('complete' in message) {
        this.progress({
          stage: 'finishing',
          label: 'Checking the copy and saving your sidebar',
          step: 1,
          total: 1,
        })
        const tx = this.tx
        const frames = tx.bundle.windows
        const commit = (paused: boolean) => {
          const before = store.data
          if (paused) tx.bundle.report.pausedSync = true
          const report = tx.finish(this.reserveLittle)
          lastSource.set(store, {
            ticket: report.id,
            root: this.location.root,
            webData: message.webData,
          })
          this.tx = undefined
          return { before, report }
        }
        const { before, report } = this.sync
          ? await this.sync.publish(this.share, () => this.live() && !!this.tx, commit)
          : commit(false)
        const patches: Patch[] = []
        for (const k of Object.keys(store.data) as (keyof Workspace)[]) {
          if (store.data[k] !== before[k])
            patches.push({ op: 'replace', path: [k], value: store.data[k] })
        }
        // Publication is durable. A closing renderer or a failing menu
        // refresh must never convert that success into a retry that duplicates data.
        try {
          if (report.device?.disabledMediaSources?.length || report.device?.hiddenMediaPaths)
            broadcast(store, 'libraryMediaChanged', undefined)
          broadcast(store, 'patch', { patches, revision: store.revision })
          send(this.ctx, 'switchReady', {
            report,
            downloads: library.downloads(),
            window: frames[0],
            activity: tx.bundle.activity,
          })
          try {
            const top = frames[0]?.stayOnTop
            if (
              top !== undefined &&
              !this.ctx.window.isDestroyed() &&
              this.ctx.window.isAlwaysOnTop() !== top
            )
              this.ctx.window.setAlwaysOnTop(top, 'floating')
            otherWindows(this.ctx, frames, tx.bundle.blankWindows, this.open)
          } catch {
            send(this.ctx, 'toast', 'The switch is saved. Some windows could not be opened.')
          }
        } finally {
          this.finish({ stage: 'done', report })
        }
        slotRefresh(store, this.refresh)
        return
      }
      let label = ''
      if ('rows' in message) {
        this.tx.stage(message.profile, message.rows)
        this.copied += message.rows.length
        await library.afterHistoryBatch()
        if (!this.live()) return
        label =
          'Copying visits from ' +
          this.tx.bundle.report.profiles.find((p) => p.id === message.profile)?.name
      } else if ('referrals' in message) {
        this.tx.stageReferrals(message.profile, message.referrals)
        this.copied += message.referrals.length
        await library.afterHistoryBatch()
        if (!this.live()) return
        label =
          'Connecting visits in ' +
          this.tx.bundle.report.profiles.find((p) => p.id === message.profile)?.name
      } else if ('picture' in message) {
        const image = nativeImage.createFromBuffer(Buffer.from(message.bytes))
        const board = this.tx.bundle.boardAssets?.includes(message.picture)
        if (image.isEmpty())
          throw new SwitchError(
            board
              ? 'An Easel picture is unreadable. Try again without the export.'
              : 'A capture is unreadable. Try again with Captures unchecked.',
          )
        this.tx.picture(message.picture, image.toPNG())
        this.copied++
        label = board ? 'Saving Easel pictures' : 'Saving Captures to your Library'
      } else throw new Error()
      if (
        label !== this.lastCopyLabel ||
        this.copied === this.total ||
        performance.now() - this.lastUpdate > 80
      ) {
        this.lastCopyLabel = label
        this.progress({ stage: 'copying', label, step: this.copied, total: this.total })
        this.lastUpdate = performance.now()
        this.expire()
      }
      this.next()
    } catch (e) {
      this.finish(
        error(
          e instanceof SwitchError
            ? e.message
            : 'Couldn’t save the switch. Check free disk space and try again.',
        ),
      )
    }
  }
}

function slotRefresh(store: WorkspaceStore, refresh: () => void) {
  try {
    refresh()
    store.onSidebarChange?.()
  } catch {
    broadcast(store, 'toast', 'The import is saved. Restart to refresh the menus.')
  }
}

// A receipt identifies the Profile. Its source folder stays in memory
// only while this is the most recent switch, never in the saved report.
export function spellingSource(ctx: WindowContext, ticket: string, profileId: string) {
  const report = readReport(ctx.library, ctx.store.data, ticket)
  const destination = matchedProfiles(report).find((p) => p.id === profileId)
  if (!ticket || report?.id !== ticket || !destination)
    throw new SwitchError('Choose an imported Profile from the switch report.')
  const source = lastSource.get(ctx.store)
  return source?.ticket === ticket ? { root: source.root, directory: destination.directory } : undefined
}

export async function switchArc(
  ctx: WindowContext,
  action: SwitchRequest,
  refresh: () => void,
  open: Open,
  reserveLittle: import('../littleShortcut').ReserveLittle,
): Promise<SwitchResult> {
  if (ctx.options.mode !== 'browser' || ctx.shared !== ctx.store || ctx.window.isDestroyed())
    return error('Use a regular window to switch from Arc.')
  if (action.op === 'reviewNotes' || action.op === 'importNotes' || action.op === 'cancelNotes')
    return switchNotes(ctx, action)
  if (
    action.op === 'reviewDocuments' ||
    action.op === 'linkDocuments' ||
    action.op === 'cancelDocuments'
  )
    return switchDocuments(ctx, action)
  const { store, window } = ctx
  const job = jobs.get(store)
  try {
    if (action.op === 'report') {
      const reports = receipts(ctx.library, store.data)
      return reports.length ? { stage: 'done', report: reports[0], reports } : { stage: 'empty' }
    }
    if (action.op === 'choose') {
      if (job && !job.closing) return error('A switch is already open. Finish or cancel it first.')
      const standard = join(app.getPath('appData'), 'Arc')
      const { filePaths, canceled } = await dialog.showOpenDialog(window, {
        title: 'Switch from Arc',
        buttonLabel: 'Review Arc Data',
        message:
          'Quit Arc, then choose its application support folder or a backup copy. The original stays in place.',
        defaultPath: standard,
        properties: ['openDirectory', 'showHiddenFiles'],
      })
      if (canceled || !filePaths[0] || window.isDestroyed()) return cancelled
      if (job?.closing) await job.closing
      if (window.isDestroyed()) return cancelled
      if (jobs.has(store)) return error('Finish the open switch first.')
      const folder = new SourceFolder(filePaths[0])
      if (folder.isStandard(standard) && appKit?.arcRunning?.()) return error(quitArc)
      let backupSidebar: string | undefined
      if (action.backup === true) {
        const picked = await dialog.showOpenDialog(window, {
          title: 'Choose a Saved Arc Sidebar',
          buttonLabel: 'Use This Sidebar',
          message:
            'Choose a sidebar JSON backup or Arc Data Export.md from this Arc installation. The Spaces and tabs will come from that file.',
          defaultPath: folder.root,
          properties: ['openFile', 'showHiddenFiles'],
        })
        if (picked.canceled || !picked.filePaths[0] || window.isDestroyed()) return cancelled
        if (jobs.has(store)) return error('Finish the open switch first.')
        backupSidebar = picked.filePaths[0]
      }
      const ticket = uid()
      const preferences = join(
        app.getPath('home'),
        'Library',
        'Preferences',
        'company.thebrowser.Browser.plist',
      )
      new Job(
        ctx,
        {
          root: folder.root,
          locale: app.getLocale(),
          standard,
          preferences,
          boostCache: action.boostCache === true,
          backupSidebar,
          ticket,
          setup: isStarter(store.data),
        },
        refresh,
        open,
        reserveLittle,
      )
      return { stage: 'chosen', ticket }
    }
    if (action.op === 'note' || action.op === 'file') {
      const profile = store.data.profiles.find((p) => p.id === action.profileId)
      const pending = profile?.pendingDocuments?.[action.id]
      if (!window.isFocused() || !profile || !pending || pending.type !== action.op)
        return error('Select the link in its original Profile.')
      const live = () =>
        !window.isDestroyed() &&
        store.data.profiles.find((p) => p.id === action.profileId)?.pendingDocuments?.[action.id]
          ?.type === action.op
      if (action.op === 'file') {
        const { filePaths, canceled } = await dialog.showOpenDialog(window, {
          title: 'Reconnect a Local File',
          buttonLabel: 'Reconnect File',
          message:
            'Choose the file for “' +
            label(pending.title, 255) +
            '” in ' +
            label(profile.name) +
            '. This Profile will remember your choice.',
          properties: ['openFile'],
          filters: [{ name: 'Browser Documents', extensions: fileExtensions }],
        })
        if (canceled || !filePaths[0] || !live()) return cancelled
        const selected = await selectFile(filePaths[0]).catch(() => undefined)
        if (!selected) return error('Choose a supported local document.')
        if (!live()) return cancelled
        ctx.library.rememberDocument(profile.id, selected.file)
        return { stage: 'file', url: selected.address.url }
      }
      const { filePaths, canceled } = await dialog.showOpenDialog(window, {
        title: 'Reconnect a Note',
        buttonLabel: 'Import Note',
        message:
          'Choose an HTML, Markdown or plain text copy for “' +
          label(pending.title, 255) +
          '”. It will be saved in ' +
          label(profile.name) +
          '.',
        properties: ['openFile', 'noResolveAliases'],
        filters: [{ name: 'Note', extensions: ['md', 'txt', 'markdown', 'html', 'htm'] }],
      })
      if (canceled || !filePaths[0] || !live()) return cancelled
      try {
        const path = filePaths[0]
        if (/\.html?$/i.test(path)) {
          const result = await linkedHTMLNote(ctx, path, profile.id, action.id)
          return live() ? result : cancelled
        }
        if (!/\.(?:md|txt|markdown)$/i.test(path)) throw Error()
        const body = new TextDecoder('utf-8', { fatal: true }).decode(readRegular(path, 2 * MB))
        if (!body || body.length > 1_000_000 || body.includes('\0')) throw Error()
        return { stage: 'note', body }
      } catch {
        return error('Choose a UTF-8 HTML, text or Markdown file under 2 MB.')
      }
    }
    if (action.op === 'passwords' || action.op === 'addresses' || action.op === 'extension') {
      const report = readReport(ctx.library, store.data, action.ticket)
      const destination = matchedProfiles(report).find((p) => p.id === action.profileId)
      if (!window.isFocused() || !report || report.id !== action.ticket || !destination)
        return error('Reopen this switch in a regular window.')
      if (action.op === 'extension') return reviewExtension(ctx, action.ticket, destination, action.id)
      const recent = lastSource.get(store)
      const source = recent?.ticket === report.id ? recent : undefined
      const { directory, id } = destination
      const stamp = action.op === 'addresses' && source?.webData.get(directory)
      const addressFile =
        source && stamp
          ? () => {
              if (lastSource.get(store) !== source) return
              const current = readReport(ctx.library, store.data, source.ticket)
              if (!matchedProfiles(current).some((p) => p.id === id && p.directory === directory)) return
              return unchangedWebData(source.root, directory, stamp)
            }
          : undefined
      return openImportedManager(ctx, id, action.op, { directory, root: source?.root, addressFile })
        ? { stage: 'empty' }
        : error('Couldn’t open saved data for this Profile.')
    }
    if (
      !job ||
      job.ctx !== ctx ||
      job.location.ticket !== (action.op === 'apply' ? action.choice.ticket : action.ticket)
    )
      return error(unavailable)
    if (
      (action.op === 'inspect' ||
        action.op === 'apply' ||
        action.op === 'sidebar' ||
        action.op === 'archiveVersion' ||
        action.op === 'windowVersion') &&
      new SourceFolder(job.location.root).isStandard(job.location.standard) &&
      appKit?.arcRunning?.()
    ) {
      job.cancel()
      return error(quitArc)
    }
    if (
      action.op === 'pinVisits' ||
      action.op === 'archivePage' ||
      action.op === 'boostScripts' ||
      action.op === 'boostCSS'
    )
      return await job.reviewPage(action)
    if (action.op === 'reviewEasels' || action.op === 'reviewNoteExport')
      return await job.reviewExport(action)
    if (action.op === 'inspect') return await job.inspect()
    if (action.op === 'sidebar' || action.op === 'archiveVersion' || action.op === 'windowVersion')
      return await job.compare(action.name, action.op)
    if (action.op === 'apply') return await job.apply(action.choice)
    if (action.op === 'cancel') await job.cancel()
    return cancelled
  } catch (e) {
    if (job && job.ctx === ctx) job.cancel()
    return error(e instanceof SwitchError ? e.message : 'Choose an accessible copy of your Arc folder.')
  }
}
