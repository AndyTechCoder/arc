import { askApplication, askApplicationSync } from './browserQuestions'
import { downloadRoot, prepareDownloadFolders, sameDirectory } from './downloadDirectory'
import { insecureDownload } from './insecureDownload'
import { downloadReview } from './downloadReview'
import { canUseMax } from './maxPolicy'
import {
  app,
  dialog,
  nativeImage,
  screen,
  shell,
  type DownloadItem,
  type Session,
  type WebContents,
} from 'electron'
import { lstat, open as openFile } from 'node:fs/promises'
import { constants, existsSync } from 'node:fs'
import { matchesFormat } from './mediaIndex'
import { saveDirectory, setDownloadsDirectory } from './saveDirectory'
import { basename, dirname, join } from 'node:path'
import { dragFileIcon, fileIconURL } from './fileIcons'
import { appKit } from './appKit'
import { withDeadline } from './deadline'
import type { DownloadOp } from '../shared/bridge'
import type { Download, ID } from '../shared/types'
import { uid } from '../shared/workspace'
import { hostOf } from '../shared/urls'
import { onDevice } from './localModel'
import { downloadInteraction, multipleDownloadDecision, type AskDownload } from './automaticDownloads'
import {
  chosenDownload,
  downloadSlot,
  freeDownloadPath,
  holdDownload,
  type DownloadTarget,
} from './downloadHolding'
import { filenameListener, type Naming } from './extensionDownloadNames'
import { claimExtensionDownload } from './extensionDownloadRequest'
import { launches } from './guestInfo'
import { archiveVersion } from './archiveResources'
import {
  downloadName,
  fileStamp,
  retainDownload,
  moveDownload,
  nameInput,
  type NameInput,
  type DownloadReference,
} from './downloadRename'
import { setTimeout as wait } from 'node:timers/promises'
import { broadcast, fromGuest, send, windows, type WindowContext } from './windows'
import { trayDragImage } from './trayDrag'
import { listedScreenshots, mediaCatalog } from './libraryMedia'
import { canOpenRecent, folderIdentity, RecentFolder } from './recentFolder'
import {
  flightGeometry,
  openableDownload,
  runningDownload,
  type FolderRequest,
  type FolderResult,
} from '../shared/downloads'

interface Transfer {
  item?: DownloadItem
  review?: ReturnType<typeof downloadReview>
  discardReview?: () => void
  staged?: string
  discard?: (cancelled: boolean) => void
  data: Download
  owner: WindowContext
  source: number
  open?: { ctx: WindowContext; path: string; clear: () => void }
}

const running = new Map<ID, Transfer>()

function toggleOpen(ctx: WindowContext, transfer: Transfer) {
  const { data, owner } = transfer
  if (owner.library !== ctx.library || !ctx.window.isFocused() || !runningDownload(data)) return
  if (transfer.open) return transfer.open.clear()
  if (!openableDownload(data)) return
  const report = () => {
    owner.library.saveDownload(data)
    broadcast(owner.store, 'download', data)
  }
  const clear = () => {
    ctx.window.off('closed', clear)
    delete transfer.open
    delete data.openWhenDone
    if (running.has(data.id)) report()
  }
  ctx.window.once('closed', clear)
  transfer.open = { ctx, path: data.path, clear }
  data.openWhenDone = true
  report()
}
// A paused transfer can outlive its tab and even its last Space. Its
// Library record is still needed to resume, approve or discard it.
export function profileDownloading(ctx: WindowContext, id: ID) {
  for (const { owner, data } of running.values())
    if (owner.library === ctx.library && data.profileId === id) return true
  return false
}

export function downloading(guest: WebContents) {
  for (const entry of running.values()) if (entry.source === guest.id) return true
  return false
}
const pointerDown = new WeakMap<WebContents, number>()

// Keep navigation-initiated transfers out of the pointer animation. The
// actual coordinates are sampled at launch, even if the pointer has moved.
export function noteDownloadGesture(guest: WebContents) {
  downloadInteraction(guest)
  pointerDown.set(guest, Date.now())
}

function windowProgress(ctx: WindowContext) {
  if (ctx.window.isDestroyed()) return
  const items = Array.from(running.values()).filter(
    (v) => v.owner === ctx && v.data.path && v.data.state === 'progressing',
  )
  if (!items.length) return ctx.window.setProgressBar(-1)
  if (items.some(({ data }) => data.size <= 0)) return ctx.window.setProgressBar(2)
  let received = 0,
    total = 0
  for (const { data } of items) {
    received += data.bytes
    total += data.size
  }
  ctx.window.setProgressBar(Math.min(1, received / total))
}
export const downloadsDirectory = (ctx: WindowContext, profileId?: ID) =>
  ctx.library.get(
    profileId ? 'directory-' + profileId : 'directory',
    ctx.library.get('directory', app.getPath('downloads')),
  )

export async function chooseDirectory(
  ctx: WindowContext,
  { profileId, reset }: { profileId: ID; reset?: boolean },
) {
  const current = () =>
    !ctx.window.isDestroyed() && ctx.store.data.profiles.some((p) => p.id === profileId)
  if (!current()) return
  if (reset) {
    setDownloadsDirectory(ctx.library, profileId, app.getPath('downloads'))
    return app.getPath('downloads')
  }
  const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window, {
    title: 'Save downloads to',
    defaultPath: downloadsDirectory(ctx, profileId),
    properties: ['openDirectory', 'createDirectory'],
  })
  if (canceled || !filePaths[0] || !current()) return
  setDownloadsDirectory(ctx.library, profileId, filePaths[0])
  return filePaths[0]
}

// The Switch receipt can show a folder name and invite a local choice.
// A path from the previous Mac never becomes a default or a picker argument.
export async function saveDialogFolder(
  ctx: WindowContext,
  { profileId, choose }: { profileId: ID; choose?: boolean },
) {
  const valid = () =>
    ctx.options.mode === 'browser' &&
    !ctx.window.isDestroyed() &&
    ctx.store.data.profiles.some((p) => p.id === profileId)
  if (!valid()) return
  const picker = () => saveDirectory(ctx, profileId, downloadsDirectory(ctx, profileId))
  if (choose === true) {
    const folder = picker()
    const { canceled, filePaths } = await dialog.showOpenDialog(ctx.window, {
      title: 'Choose Save Folder',
      message:
        'Save dialogs for this Profile will start here. Automatic downloads keep their current folder.',
      defaultPath: folder.directory,
      properties: ['openDirectory', 'createDirectory'],
    })
    if (!valid()) return
    if (!canceled && filePaths.length === 1) folder.remember(filePaths[0])
  }
  return basename(picker().directory) || '/'
}

export function availablePath(directory: string, filename: string) {
  return freeDownloadPath(
    directory,
    filename,
    [...running.values()].map(({ data }) => data.path),
  )
}

// Chromium reports this tab's origin even for WebContents.downloadURL.
// An ordinary page download can race a user action for the very same URL.
// A one-use fragment stays off the wire, follows the first URL in the
// redirect chain and lets Chromium retain the page's actual request context.
const saveAs = new WeakMap<WebContents, Set<string>>()
export function downloadAs(guest: WebContents, url: string) {
  if (guest.isDestroyed()) return
  const pending = saveAs.get(guest) ?? new Set<string>()
  const suffix = '#' + uid()
  pending.add(suffix)
  saveAs.set(guest, pending)
  try {
    guest.downloadURL(url + suffix)
  } catch {
    pending.delete(suffix)
    const owner = fromGuest(guest)
    if (owner) send(owner, 'toast', 'Could not save this download.')
  }
}

function takeSaveAs(guest: WebContents, item: DownloadItem) {
  const pending = saveAs.get(guest)
  if (!pending?.size) return
  const first = item.getURLChain()[0] ?? item.getURL()
  const suffix = first.slice(first.lastIndexOf('#'))
  if (!pending.delete(suffix)) return
  // A redirect with its own fragment replaces the original one.
  const final = item.getURL()
  return final.endsWith(suffix) ? final.slice(0, -suffix.length) : final
}

// A burst of attachments gets one permission prompt. If this Profile
// asks where to save each file, present only one Save sheet at a time.
const panels = new WeakMap<WindowContext, Promise<void>>()
export function chooseHeldFile(
  ctx: WindowContext,
  profileId: ID,
  name: string,
  current: () => boolean,
  {
    message,
    folders,
    preferExisting,
  }: { message?: string; folders?: readonly string[]; preferExisting?: boolean } = {},
) {
  const panel = (panels.get(ctx) ?? Promise.resolve()).then(async () => {
    if (!current() || ctx.window.isDestroyed()) return
    // Resolve only when this sheet reaches the front. A preceding sheet
    // may just have selected a different project folder.
    const base = downloadsDirectory(ctx, profileId)
    const folder = saveDirectory(ctx, profileId, base)
    const eligible = () =>
      !ctx.window.isDestroyed() && current() && (!folders || downloadsDirectory(ctx, profileId) === base)
    const proposal =
      folders &&
      (await prepareDownloadFolders(base, folders, eligible, async () => {
        const answer = await askApplication(ctx.window, {
          type: 'question',
          message: 'Create folders for this download?',
          detail:
            (message ?? 'Download') +
            '\n\nCreate “' +
            folders.join(' / ') +
            '” in “' +
            base +
            '”.\n\nChoose the filename in the next window.',
          buttons: ['Cancel', 'Create Folders'],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })
        return answer.response === 1
      }))
    if (folders && !proposal) return
    let keep = false
    try {
      if (!eligible()) return
      // “overwrite” is only a suggested name. The user must confirm the
      // destination, including replacement, in the native Save panel.
      const at = proposal?.directory.path ?? folder.directory
      const choice = await dialog.showSaveDialog(ctx.window, {
        defaultPath: preferExisting ? join(at, basename(name)) : availablePath(at, name),
        ...(message && {
          title: message,
          message: preferExisting
            ? message + '\nThe extension asked to replace a file. Choose a different name to keep both.'
            : message,
        }),
        properties: ['showOverwriteConfirmation'],
      })
      if (choice.canceled || !choice.filePath || !eligible()) return
      if (proposal && !(await sameDirectory(proposal.directory))) return
      const selected = proposal && (await downloadRoot(dirname(choice.filePath)))
      const suggested = !!proposal && proposal.directory.identity === selected?.identity
      const parent = suggested ? proposal.directory : selected
      const path = parent ? join(parent.path, basename(choice.filePath)) : choice.filePath
      const target = await chosenDownload(path, parent)
      if (!eligible()) return
      // An extension-specific folder must not become the starting point
      // for an unrelated Save panel or nest the next suggestion twice.
      if (!suggested) folder.remember(dirname(target.path))
      keep = suggested
      return target
    } finally {
      if (!keep) await proposal?.discard()
    }
  })
  panels.set(
    ctx,
    panel.then(
      () => {},
      () => {},
    ),
  )
  return panel
}

export function listenForDownloads(ses: Session, profileId: ID, askPermission: AskDownload) {
  ses.on('will-download', (event, item, guest: WebContents) => {
    const request = claimExtensionDownload(guest, item, profileId)
    const ctx = request?.ctx ?? fromGuest(guest)
    if (!ctx) {
      event.preventDefault()
      return
    }
    const savedURL = request ? undefined : takeSaveAs(guest, item)
    const explicit = savedURL !== undefined
    // A one-shot extension request has already shown a native Save panel.
    // Use the same private holding directory and publish checks as a site
    // waiting for permission, even for an instant or zero-byte response.
    const access = request
      ? Promise.resolve(true)
      : explicit ||
        multipleDownloadDecision(ctx, guest, profileId, item.getInitiatorOrigin(), askPermission)
    if (access === false) {
      event.preventDefault()
      return
    }
    const pointer = screen.getCursorScreenPoint()
    const bounds = ctx.window.getContentBounds()
    const point = { x: pointer.x - bounds.x, y: pointer.y - bounds.y }
    let filename = request ? basename(request.target.path) : item.getFilename()
    const nextDestination = () => availablePath(downloadsDirectory(ctx, profileId), filename)
    let destination = request?.target.path ?? nextDestination()
    const fromClick =
      explicit || (item.hasUserGesture() && Date.now() - (pointerDown.get(guest) ?? 0) < 30_000)
    pointerDown.delete(guest)
    const profile = ctx.store.data.profiles.find((p) => p.id === profileId)
    let ask = !!request || explicit || (profile?.askDownload ?? ctx.store.data.settings.askDownload)
    // An extension grant is limited to one secure origin. For a page
    // download, check the initiator and every hop before assigning a path.
    const insecure = request
      ? undefined
      : insecureDownload(
          filename,
          item.getURL(),
          item.getURLChain(),
          item.getInitiatorOrigin() || guest.getURL(),
          profile?.httpsFirst,
        )
    const determine =
      !insecure && !request && !explicit && ctx.options.mode !== 'incognito'
        ? filenameListener(ses, ctx.library, profileId, item.getURL())
        : undefined
    let naming: Naming | undefined
    let suggested = false
    const automatic = !determine && !insecure && access === true && !ask
    let hold: ReturnType<typeof holdDownload> | undefined
    let sheet: ReturnType<typeof saveDirectory> | undefined
    if (automatic || insecure || access !== true || determine) {
      try {
        hold = automatic
          ? holdDownload(dirname(destination), basename(destination), true)
          : holdDownload(app.getPath('temp'), basename(destination))
        item.setSavePath(hold.path)
        // The extension chooser has already returned. Pausing an item
        // before Chromium has assigned its target and immediately resuming
        // can leave the network pipe stalled until the server closes it.
        if (!request && !automatic && !insecure && (!determine || access !== true)) item.pause()
      } catch {
        hold?.discard()
        if (automatic && !ctx.window.isDestroyed()) send(ctx, 'toast', 'Could not save this download.')
        request?.fail()
        event.preventDefault()
        return
      }
    } else {
      sheet = saveDirectory(ctx, profileId, downloadsDirectory(ctx, profileId))
      item.setSaveDialogOptions({ defaultPath: availablePath(sheet.directory, filename) })
    }
    const data: Download = {
      id: uid(),
      profileId,
      name: automatic ? basename(destination) : filename,
      path: automatic ? destination : '',
      source: savedURL ?? item.getURL(),
      mime: item.getMimeType(),
      ...(request && { requestedBy: request.requestedBy }),
      bytes: 0,
      size: item.getTotalBytes(),
      state: 'progressing',
      started: Date.now(),
    }
    const input =
      !ask &&
      !insecure &&
      (ctx.options.mode === 'browser' || ctx.options.mode === 'little') &&
      canUseMax(ctx, 'tidyDownloads')
        ? nameInput(
            basename(destination),
            guest.getTitle(),
            hostOf(guest.getURL()) || hostOf(item.getURL()),
          )
        : undefined
    const transfer: Transfer = {
      item,
      data,
      owner: ctx,
      source: guest.id,
      discard: hold?.discard,
      staged: automatic ? hold?.path : undefined,
    }
    running.set(data.id, transfer)
    let launched = false
    // A native download can replace the very first navigation. Chromium
    // then has no page to show. A download made by an existing document
    // must never close its source tab, even for an identical URL.
    const launch = launches.get(guest)
    let provisional =
      !!launch &&
      launch.profileId === profileId &&
      (!guest.getURL() || guest.getURL() === 'about:blank') &&
      item.getURLChain().some((url) => url.split('#')[0] === launch.url.split('#')[0])
    let target: DownloadTarget | undefined = automatic ? { path: destination } : undefined
    const current = () => running.get(data.id) === transfer
    const snapshot = () => {
      if (!hold && item.getSavePath()) {
        data.path = item.getSavePath()
        data.name = basename(data.path)
        if (
          sheet &&
          (data.state === 'progressing' || data.state === 'paused' || data.state === 'completed')
        ) {
          sheet.remember(dirname(data.path))
          sheet = undefined
        }
      }
      data.size = item.getTotalBytes()
      data.bytes = item.getReceivedBytes()
      if (data.state === 'progressing') data.bytesPerSecond = item.getCurrentBytesPerSecond()
      else delete data.bytesPerSecond
    }
    let started = request?.started
    const report = (confirmed = true, row = data) => {
      if (confirmed && provisional && launch) {
        provisional = false
        if (!guest.isDestroyed() && (!guest.getURL() || guest.getURL() === 'about:blank'))
          send(ctx, 'downloadNavigation', { pageId: launch.pageId, guestId: guest.id })
      }
      if (!confirmed || (row.state !== 'blocked' && !row.path && (ask || row.state === 'cancelled')))
        return
      ctx.library.saveDownload(row)
      naming?.published()
      naming = undefined
      if (started) {
        started(ctx.library.downloadNumber(data.id))
        started = undefined
      }
      broadcast(ctx.store, 'download', row)
      windowProgress(ctx)
      if (
        !launched &&
        !ctx.window.isDestroyed() &&
        (row.state === 'blocked' || (row.path && (runningDownload(row) || row.state === 'completed')))
      ) {
        launched = true
        send(ctx, 'downloadStarted', { id: data.id, profileId, point: fromClick ? point : undefined })
      }
    }
    let last = 0
    let trailing: NodeJS.Timeout | undefined
    const sample = () => {
      trailing = undefined
      if (!current() || !transfer.item) return
      last = Date.now()
      snapshot()
      report()
    }
    item.on('updated', (_, state) => {
      if (!current()) return
      if (hold && !target) {
        // Wait for Chromium to assign a target before pausing for
        // review. A pause in will-download can strand the first chunk.
        if (insecure && state === 'progressing' && !item.isPaused() && item.getReceivedBytes() > 0)
          item.pause()
        return
      }
      // Only a terminal interruption is a failure. A stalled item with
      // resumable data must keep its Resume action and progress ring.
      const next = item.isPaused() || (state === 'interrupted' && item.canResume()) ? 'paused' : state
      // A server can send an initial chunk and then wait indefinitely.
      // Publish the last change in a burst even if there is no next one.
      const remaining = 100 - (Date.now() - last)
      if (next === data.state && remaining > 0) {
        trailing ??= setTimeout(sample, remaining)
        return
      }
      clearTimeout(trailing)
      data.state = next
      sample()
    })
    const finish = async () => {
      if (hold && target && data.state === 'completed') {
        try {
          // A second app may save into the same folder during the
          // transfer. Never reuse that file or replay the request. A
          // name chosen in a Save dialog always needs fresh consent.
          let output = target
          for (let attempt = 0; ; attempt++) {
            try {
              await hold.publish(output, data.bytes, current)
              break
            } catch (error) {
              if (
                ask ||
                attempt >= 10 ||
                !current() ||
                (error as NodeJS.ErrnoException).code !== 'EEXIST'
              )
                throw error
              output = { path: availablePath(dirname(target.path), filename) }
            }
          }
          data.path = output.path
          data.name = basename(output.path)
        } catch {
          data.state = 'interrupted'
          if (current() && !ctx.window.isDestroyed()) send(ctx, 'toast', 'Could not save this download.')
        }
      }
      hold?.discard(data.state === 'cancelled')
      if (!running.delete(data.id)) return
      const open = transfer.open
      open?.clear()
      report()
      if (data.state !== 'completed' || !data.path) return
      const tidy =
        !open && !suggested && data.path === destination && !ctx.window.isDestroyed() ? input : undefined
      if (tidy) pendingNames.add(data.id)
      // Chromium can finalize a file long after the pointer flight began.
      // Let the original name land in the bin before applying a suggestion.
      const detached = ctx.state.layout.sidebarHidden || ctx.options.mode === 'little'
      const landing = Date.now() + flightGeometry(point, bounds.width, bounds.height, detached).duration
      void finishDownload(ctx, data, tidy, landing, open)
        .catch(() => {})
        .finally(() => pendingNames.delete(data.id))
    }
    item.once('done', (_, state) => {
      clearTimeout(trailing)
      delete transfer.item
      if (!current()) return hold?.discard(true)
      data.state = state
      data.finished = Date.now()
      snapshot()
      if (!hold || target) void finish()
      else if (state !== 'completed') transfer.discardReview?.()
    })
    if (!hold || automatic) {
      snapshot()
      report(!ask)
      return
    }
    const cancel = () => {
      request?.fail()
      if (!running.delete(data.id)) return
      transfer.item?.cancel()
      hold?.discard(true)
      naming?.cancel()
      if (transfer.review) {
        transfer.review.discard()
        ctx.library.forgetDownload(data.id)
        broadcast(ctx.store, 'removeDownload', [data.id])
      }
    }
    const authorize = async () => {
      if (!(await access) || !current() || ctx.window.isDestroyed()) return cancel()
      let chooser = ctx
      if (insecure) {
        if (!transfer.item && data.state !== 'completed') return cancel()
        // The network may already have finished, even after pause().
        // Keep its state separate from the pathless row shown for review.
        const review = (transfer.review = downloadReview(ctx, data, insecure))
        transfer.discardReview = cancel
        report(true, {
          ...data,
          state: 'blocked',
          bytes: 0,
          bytesPerSecond: undefined,
          finished: undefined,
        })
        const approved = await review.decision
        if (
          !approved ||
          !current() ||
          approved.window.isDestroyed() ||
          !approved.store.data.profiles.some((p) => p.id === profileId)
        )
          return cancel()
        chooser = approved
        data.insecure = true
      }
      let message: string | undefined
      let folders: string[] | undefined
      let accepted = current
      if (determine) {
        if (!transfer.item && data.state !== 'completed') return cancel()
        // The network may finish before the reply. Keep the original
        // bytes private until we have a destination, including for a new
        // Save panel requested by the manager.
        transfer.discardReview = cancel
        naming = determine(data, cancel)
        const choice = await naming?.choice
        if (
          !current() ||
          ctx.window.isDestroyed() ||
          !ctx.store.data.profiles.some((p) => p.id === profileId)
        )
          return cancel()
        if (choice?.current()) {
          filename = choice.filename
          suggested = true
          ask ||= choice.prompt
          message = 'Filename suggested by ' + choice.manager
          if (choice.folders) {
            folders = choice.folders
            accepted = () => current() && choice.current()
          }
        }
      }
      const chosen =
        request?.target ??
        (ask
          ? await chooseHeldFile(chooser, profileId, filename, accepted, { message, folders })
          : { path: nextDestination() })
      if (!chosen || !accepted() || inUse(chosen.path)) return cancel()
      delete transfer.review
      delete transfer.discardReview
      target = chosen
      destination = data.path = chosen.path
      data.name = basename(chosen.path)
      if (!transfer.item) return finish()
      if (!request && item.isPaused()) item.resume()
      if (transfer.item) {
        snapshot()
        report()
      }
    }
    void authorize().catch(cancel)
  })
}

const pendingNames = new Set<ID>()
const reversible = new Map<
  ID,
  { ctx: WindowContext; original: string; path: string; reference: DownloadReference }
>()
function expireName(id: ID) {
  const pending = reversible.get(id)
  if (!pending) return
  reversible.delete(id)
  void pending.reference.handle.close().catch(() => {})
}
const inUse = (path: string) =>
  Array.from(running.values()).some(({ data }) => downloadSlot(data.path) === downloadSlot(path))
function record(ctx: WindowContext, data: Download, path: string) {
  const updated = { ...data, name: basename(path), path }
  ctx.library.saveDownload(updated)
  broadcast(ctx.store, 'download', updated)
}

async function finishDownload(
  ctx: WindowContext,
  data: Download,
  input: NameInput | undefined,
  landing: number,
  open?: Transfer['open'],
) {
  const { id, path, profileId } = data
  const reference = input && !open ? await retainDownload(path, data.bytes) : undefined
  let retained = false
  try {
    const stamp = reference?.stamp ?? (await fileStamp(path, data.bytes))
    if (!stamp || ctx.library.download(id)?.path !== path) return
    data.fileVersion = archiveVersion(stamp)
    ctx.library.saveDownload(data)
    if (open && open.path === path && !open.ctx.window.isDestroyed()) {
      // A one-shot choice belongs to this exact transfer, never the source
      // site or a future file with the same name. Preserve the chosen name.
      try {
        const current = await checkDownload(open.ctx, data)
        if (!openableDownload(data) || current.mode & 0o111n || (await shell.openPath(path)))
          throw Error('Could not open this download.')
      } catch {
        if (!open.ctx.window.isDestroyed()) send(open.ctx, 'toast', 'Could not open this download.')
      }
      return
    }
    if (!input || !reference) return
    const valid = () =>
      pendingNames.has(id) &&
      !ctx.window.isDestroyed() &&
      canUseMax(ctx, 'tidyDownloads') &&
      ctx.store.data.profiles.some((p) => p.id === profileId) &&
      ctx.library.download(id)?.path === path
    if (!valid()) return
    const filename = downloadName(input, await onDevice('filename', input, valid))
    if (!filename || !valid()) return
    const delay = Math.max(data.started + 2600, landing) - Date.now()
    if (delay > 0) await wait(delay)
    if (!valid()) return
    const result = await moveDownload(path, reference, filename, valid, inUse)
    if (!result || ctx.library.download(id)?.path !== path) return
    record(ctx, data, result.path)
    if (!result.reference || ctx.window.isDestroyed()) return
    reversible.set(id, { ctx, original: path, path: result.path, reference: result.reference })
    retained = true
    setTimeout(() => expireName(id), 15_000).unref()
    send(ctx, 'downloadRenamed', {
      id,
      profileId,
      original: basename(path),
      name: basename(result.path),
    })
  } finally {
    if (reference && !retained) await reference.handle.close()
  }
}

// Only the initiating window can undo, once. The renderer never specifies
// destination paths and a later download can safely reclaim the old name.
export async function revertDownloadName(ctx: WindowContext, id: ID) {
  const pending = reversible.get(id)
  if (!pending || pending.ctx !== ctx) return false
  reversible.delete(id)
  const { path, original, reference } = pending
  try {
    const data = ctx.library.download(id)
    const valid = () => !ctx.window.isDestroyed() && ctx.library.download(id)?.path === path
    if (!data || !valid()) return false
    const result = await moveDownload(path, reference, basename(original), valid, inUse, true)
    if (!result || !valid()) return false
    record(ctx, data, result.path)
    return true
  } finally {
    await reference.handle.close()
  }
}

export async function downloadFile(data: Download) {
  const stamp = !data.imported && data.path ? await fileStamp(data.path) : undefined
  if (!stamp) return 'missing' as const
  if (data.arcDownload?.linked && (!data.fileVersion || stamp.mode & 0o111n)) return 'changed' as const
  if (data.fileVersion && archiveVersion(stamp) !== data.fileVersion) return 'changed' as const
  return stamp
}

export async function checkDownload(ctx: WindowContext, data: Download) {
  const stamp = await downloadFile(data)
  if (
    typeof stamp === 'string' ||
    ctx.window.isDestroyed() ||
    !ctx.store.data.profiles.some((p) => p.id === data.profileId) ||
    ctx.library.download(data.id)?.path !== data.path
  )
    throw Error('This download changed or moved. Check the original file in its folder.')
  return stamp
}

export function browsingCounts(ctx: WindowContext, profile: ID, since: number) {
  return ctx.library.browsingCounts(profile, since, [...running.keys()])
}

export function forgetDownloads(ctx: WindowContext, profile: ID, since: number) {
  const ids = ctx.library.forgetDownloads(profile, since, [...running.keys()])
  if (!ids.length) return
  for (const id of ids) {
    pendingNames.delete(id)
    expireName(id)
  }
  broadcast(ctx.store, 'removeDownload', ids)
}

export async function controlDownload(
  ctx: WindowContext,
  id: ID,
  action: DownloadOp,
  { trayOrder, checkRemoval }: { trayOrder?: number; checkRemoval?: () => void } = {},
) {
  const data = ctx.library.download(id)
  if (!data || !ctx.store.data.profiles.some((p) => p.id === data.profileId)) return
  if (['open', 'show', 'drag', 'remove'].includes(action)) pendingNames.delete(id)
  if (action === 'remove') expireName(id)
  const transfer = running.get(id)
  if (data.state === 'blocked') {
    if (!transfer?.review || transfer.owner.library !== ctx.library) return
    if (action === 'cancel') return transfer.discardReview?.()
    return transfer.review.respond(ctx, action)
  }
  const item = transfer?.item
  switch (action) {
    case 'toggleOpen':
      if (transfer) toggleOpen(ctx, transfer)
      break
    case 'remove':
      if (transfer) return
      if (
        data.path &&
        data.state === 'completed' &&
        folderPreferences(ctx, data.profileId).enabled &&
        typeof (await downloadFile(data)) !== 'string'
      ) {
        const file = await lstat(data.path).catch(() => undefined)
        if (ctx.window.isDestroyed()) return
        if (file?.isFile()) {
          checkRemoval?.()
          hideRecent(ctx, data.profileId, folderIdentity(file))
        }
      }
      checkRemoval?.()
      ctx.library.forgetDownload(id)
      broadcast(ctx.store, 'removeDownload', id)
      break
    case 'cancel':
      item?.cancel()
      break
    case 'pause':
      item?.pause()
      break
    case 'resume':
      item?.resume()
      break
    case 'show':
      if (data.path && !data.imported) {
        if (data.arcDownload?.linked) await checkDownload(ctx, data)
        const path = item && transfer?.staged ? transfer.staged : data.path
        const part = path + '.crdownload'
        shell.showItemInFolder(item && existsSync(part) ? part : path)
      }
      break
    case 'open':
      if (data.state !== 'completed' || !data.path || data.imported) return
      if (data.arcDownload?.linked && !openableDownload(data)) {
        await checkDownload(ctx, data)
        shell.showItemInFolder(data.path)
        return
      }
      if (
        /\.(?:exe|app|dmg|pkg|bat|cmd|com|msi|sh|command|desktop|js|mjs|ps1|vbs|run|appimage)$/i.test(
          data.path,
        )
      ) {
        shell.showItemInFolder(data.path)
        return
      }
      await checkDownload(ctx, data)
      if (await shell.openPath(data.path)) shell.showItemInFolder(data.path)
      break
    case 'drag':
      if (data.state !== 'completed' || !data.path) return
      {
        const stat = await checkDownload(ctx, data)
        const icon = (await trayDragImage(ctx, trayOrder)) ?? (await dragFileIcon(data.path))
        if (!icon) return
        const current = await checkDownload(ctx, data)
        if (archiveVersion(current) === archiveVersion(stat))
          ctx.window.webContents.startDrag({ file: data.path, icon })
      }
      break
  }
}

// A regular window can close without ending its transfers. An Incognito
// window owns its private session, and quitting ends every session. Ask
// once per close attempt, including paused items and pending destinations.
export function downloadCloseCheck(privateWindow?: WindowContext) {
  const approved = new Set<ID>()
  return () => {
    const current = [...running.values()].filter(
      ({ owner, data }) => (!privateWindow || owner === privateWindow) && !approved.has(data.id),
    )
    if (!current.length) return
    const options: Electron.MessageBoxSyncOptions = {
      type: 'warning',
      message: 'Downloads in progress',
      detail: privateWindow
        ? 'There are downloads in progress. Closing this Incognito window will cancel them.'
        : 'There are downloads in progress. Closing the application will cancel them.',
      buttons: ['Keep browsing', privateWindow ? 'Close Window' : 'Close Arc'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    }
    const choice = askApplicationSync(privateWindow?.window, options)
    if (choice !== 1) return false
    for (const { data } of current) approved.add(data.id)
    return true
  }
}

// Only run once site prompts have also approved the close. A delayed
// Chromium callback must not write through an already closed database.
export function cancelDownloads(privateWindow?: WindowContext) {
  for (const [id, { item, owner, data, open, discard, discardReview }] of running) {
    if (privateWindow && owner !== privateWindow) continue
    if (discardReview) {
      discardReview()
      continue
    }
    running.delete(id)
    open?.clear()
    item?.cancel()
    discard?.(true)
    if (data.path) {
      data.state = 'cancelled'
      data.finished = Date.now()
      delete data.bytesPerSecond
      owner.library.saveDownload(data)
    }
  }
}

// Bound pending Quick Look work even after the caller times out. Some
// providers never settle. Scrolling the Library must still be responsive.
let pendingThumbnails = 0
const movieFile = /\.(?:m4v|mov|mp4)$/i
async function quickLookDownload(ctx: WindowContext, file: Download) {
  if (process.platform !== 'darwin' || !file.fileVersion || file.insecure || pendingThumbnails >= 12)
    return
  const stamp = await checkDownload(ctx, file)
  if (stamp.mode & 0o111n) return
  if (movieFile.test(file.path)) {
    const handle = await openFile(
      file.path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    )
    try {
      const current = await handle.stat({ bigint: true })
      if (
        !current.isFile() ||
        current.nlink !== 1n ||
        current.mode & 0o111n ||
        archiveVersion(current) !== file.fileVersion
      )
        return
      const header = Buffer.alloc(12)
      if ((await handle.read(header, 0, 12, 0)).bytesRead !== 12 || !matchesFormat(header, 'video/mp4'))
        return
    } finally {
      await handle.close()
    }
    await checkDownload(ctx, file)
  }
  if (pendingThumbnails >= 12) return
  const render = async () => {
    pendingThumbnails++
    try {
      return await nativeImage.createThumbnailFromPath(file.path, { width: 96, height: 96 })
    } finally {
      pendingThumbnails--
    }
  }
  const thumbnail = await withDeadline(render())
  if (!thumbnail || thumbnail.isEmpty()) return
  const current = await checkDownload(ctx, file)
  if (current.mode & 0o111n) return
  return thumbnail.toDataURL()
}

// The Library uses file icons for documents and a still frame for movies.
export async function downloadIcon(ctx: WindowContext, id: ID) {
  const item = ctx.library.download(id)
  if (
    !item?.path ||
    item.state !== 'completed' ||
    !ctx.store.data.profiles.some((p) => p.id === item.profileId)
  )
    return
  const file = await downloadFile(item)
  if (typeof file === 'string') return { unavailable: file }
  if (movieFile.test(item.path)) {
    const frame = await quickLookDownload(ctx, item).catch(() => undefined)
    if (frame) return { kind: 'Movie', image: frame }
    const current = await downloadFile(item)
    if (typeof current === 'string') return { unavailable: current }
  }
  // An unavailable icon service should leave a generic document glyph.
  // It tells us nothing about whether the original file is still present.
  return {
    kind: appKit?.downloadKind?.(item.path),
    image: await fileIconURL(item.path).catch(() => undefined),
  }
}

// Resolve IDs only through this window's own download store. Never
// generate a preview from a caller-provided filesystem path.
export async function downloadImages(ctx: WindowContext, profileId: ID, ids: ID[], namesOnly = false) {
  if (!ctx.store.data.profiles.some((p) => p.id === profileId)) return []
  const wanted = new Set(ids.slice(0, 32))
  const files = ctx.library
    .downloads()
    .filter((d) => d.profileId === profileId && d.state === 'completed' && wanted.has(d.id) && d.path)
  const result: { id: ID; image?: string; thumbnail?: boolean; modified?: number }[] = []
  for (const file of files) {
    if (result.length >= 6) break
    const stat = await downloadFile(file)
    if (typeof stat === 'string') continue
    result.push({ id: file.id, modified: Number(stat.mtimeNs) / 1e6 })
  }
  if (namesOnly) return result
  await Promise.all(
    result.map(async (item) => {
      const file = files.find((f) => f.id === item.id)!
      if (
        /\.(?:png|jpe?g|gif|heic|webp|avif|txt|pdf|md|rtf)$/i.test(file.path) ||
        movieFile.test(file.path)
      ) {
        const image = await quickLookDownload(ctx, file).catch(() => undefined)
        if (image) {
          item.image = image
          item.thumbnail = true
          return
        }
      }
      try {
        item.image = await fileIconURL(file.path)
      } catch {
        /* The file name and a generic document glyph still work. */
      }
    }),
  )
  return result
}

type FolderPreferences = { enabled: boolean; hidden: string[] }
const trays = new WeakMap<WindowContext, { profileId: ID; folder: RecentFolder }>()
const registered = new WeakSet<WindowContext>()
function folderPreferences(ctx: WindowContext, id: ID): FolderPreferences {
  const setting = ctx.library.get<FolderPreferences | undefined>('tray-' + id, undefined)
  return {
    enabled: setting?.enabled === true,
    hidden: Array.isArray(setting?.hidden) ? setting.hidden : [],
  }
}
function closeTray(ctx: WindowContext) {
  trays.get(ctx)?.folder.close()
  trays.delete(ctx)
}
function saveTray(ctx: WindowContext, profileId: ID, prefs: FolderPreferences) {
  ctx.library.put('tray-' + profileId, prefs)
  for (const frame of windows.values()) {
    if (frame.library !== ctx.library) continue
    const live = trays.get(frame)
    if (live?.profileId === profileId) {
      if (prefs.enabled) live.folder.hide(new Set(prefs.hidden))
      else closeTray(frame)
    }
    send(frame, 'recentFolderChanged', profileId)
  }
}
function hideRecent(ctx: WindowContext, profileId: ID, identity: string) {
  const prefs = folderPreferences(ctx, profileId)
  if (prefs.enabled)
    saveTray(ctx, profileId, {
      ...prefs,
      hidden: [...new Set([...prefs.hidden, identity])].slice(-1000),
    })
}
function recentRoot() {
  return !app.isPackaged && process.env.ARC_TEST_PROFILE
    ? join(app.getPath('userData'), 'Downloads')
    : app.getPath('downloads')
}
export async function recentFolder(ctx: WindowContext, request: FolderRequest): Promise<FolderResult> {
  const { profileId, op } = request
  const empty = { enabled: false, hidden: 0, files: [] }
  if (
    !['browser', 'blank'].includes(ctx.options.mode) ||
    !ctx.store.data.profiles.some((p) => p.id === profileId)
  )
    return empty
  const prefs = folderPreferences(ctx, profileId)
  const state: FolderResult = { ...empty, enabled: prefs.enabled, hidden: prefs.hidden.length }
  if (op === 'status') return state
  if (op === 'enable' || op === 'disable' || op === 'reset') {
    const next = op === 'reset' ? { ...prefs, hidden: [] } : { ...prefs, enabled: op === 'enable' }
    saveTray(ctx, profileId, next)
    return { ...state, enabled: next.enabled, hidden: next.hidden.length }
  }
  const active = trays.get(ctx)
  if (op === 'leave') {
    if (active?.profileId === profileId) closeTray(ctx)
    return state
  }
  if (!prefs.enabled) return empty
  const media = mediaCatalog(ctx)
  if (op === 'watch') {
    if (!active || active.profileId !== profileId || active.folder.root !== recentRoot()) {
      closeTray(ctx)
      const folder = new RecentFolder(
        recentRoot(),
        () => send(ctx, 'recentFolderChanged', profileId),
        () => media.ignoredPaths,
      )
      trays.set(ctx, { profileId, folder })
      if (!registered.has(ctx)) {
        registered.add(ctx)
        ctx.window.once('closed', () => closeTray(ctx))
      }
    }
    const folder = trays.get(ctx)!.folder
    const known = new Set(ctx.library.downloads().map((item) => item.path))
    for (const path of listedScreenshots()) known.add(path)
    try {
      const files = await folder.list(known, new Set(prefs.hidden))
      return trays.get(ctx)?.folder === folder ? { ...state, files } : empty
    } catch {
      if (trays.get(ctx)?.folder === folder) closeTray(ctx)
      return { ...state, blocked: true }
    }
  }
  if (
    !active ||
    active.profileId !== profileId ||
    active.folder.root !== recentRoot() ||
    !('id' in request)
  )
    return state
  const entry = await active.folder.item(request.id)
  if (op === 'hide') {
    hideRecent(ctx, profileId, entry.identity)
  } else if (op === 'show' || op === 'open') {
    if (op === 'show' || !canOpenRecent(entry) || (await shell.openPath(entry.path)))
      shell.showItemInFolder(entry.path)
  } else if (op === 'icon') {
    const url = await fileIconURL(entry.path, entry.file.directory).catch(() => undefined)
    if (!url || ctx.window.isDestroyed() || trays.get(ctx) !== active) return state
    await active.folder.item(request.id)
    if (trays.get(ctx) === active) state.icon = url
  } else if (op === 'drag') {
    const icon =
      (await trayDragImage(ctx, request.trayOrder)) ??
      (await dragFileIcon(entry.path, entry.file.directory))
    if (!icon || icon.isEmpty() || ctx.window.isDestroyed() || trays.get(ctx) !== active) return state
    await active.folder.item(request.id)
    if (!ctx.window.isDestroyed() && trays.get(ctx) === active)
      ctx.window.webContents.startDrag({ file: entry.path, icon })
  }
  return state
}
