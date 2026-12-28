import type { NavigationEntry, WebContents } from 'electron'
import { setTimeout as delay } from 'node:timers/promises'
import { readPlayback, resumePlayback, type PlaybackPoint } from './playbackHandoff'
import type { Requests } from '../shared/bridge'
import type { PageKey } from '../shared/nativePage'
import { webURL } from '../shared/urls'
import { replayableEntries } from './sourceDocument'
import { tabZoom } from './extensionZoom'
import { autoDiscardable } from './extensionRetention'
import { findPage, locate, spaceById } from '../shared/workspace'
import { whenMainCommit, send, type WindowContext } from './windows'
import { canFocusChild } from './desktopFrame'
import { moveNativePage, nativeEnabled, prepareNativeMove } from './nativePage'
import { confirmHandoff, resumeEdit } from './unload'
import { documentLocation } from './localDocuments'
import type { WorkspaceStore } from './storage'

type Source = Requests['prepareGuest'][0]
export interface Handoff {
  index: number
  entries: NavigationEntry[]
  playback?: PlaybackPoint[]
  edited?: boolean
}
interface Seat {
  context: WindowContext
  source: Source
  guest?: WebContents
  handoff?: Handoff
  arriving?: { native: PageKey; url: string; child?: boolean; peekSource?: Source }
  edited?: number | 'restored'
  played?: boolean
  pendingPlayback?: PlaybackPoint[]
}

// A tab can be selected in two regular windows. Never let two guests
// navigate that shared sidebar entry independently. Standalone and private
// windows have their own stores, even when they share a Profile.
const owners = new WeakMap<WorkspaceStore, Map<string, Seat>>()

function sameDocument(ctx: WindowContext, source: Source) {
  const item = findPage(ctx.store.data, source.pageId)
  if (!item || item.tab.sleeping || item.page.url !== source.url) return false
  const pos = locate(ctx.store.data, item.tab.id, ctx.state.spaceId)
  return !!pos && spaceById(ctx.store.data, pos.spaceId).profileId === source.profileId
}

// A renderer may receive a delayed yield immediately after the next focus
// event. Ask the native window to arbitrate before recreating the guest.
export function canReclaim(ctx: WindowContext, source: Source) {
  return canFocusChild(ctx.window) && sameDocument(ctx, source)
}

function transfer(source: Source, prior: Seat): Handoff | undefined {
  if (prior.source.profileId !== source.profileId || !sameDocument(prior.context, source)) return
  const { guest } = prior
  if (!guest || guest.isDestroyed() || !guest.getURL())
    return prior.source.url === source.url ? prior.handoff : undefined
  if (guest.getURL() !== source.url) return
  const history = guest.navigationHistory
  const index = history.getActiveIndex()
  const entries = replayableEntries(guest, index, history.getAllEntries())
  if (entries[index]?.url !== source.url || entries.some((e) => !webURL(e.url))) return
  // Pass the same tab's opaque Chromium session entries directly between
  // WebContents in the main process. Do not decode them or put them in
  // IPC, a durable snapshot, a duplicate tab, or a different partition.
  return { index, entries, edited: !!prior.edited }
}

// Chromium batches the active entry's form and scroll updates. During a
// very fast window switch retain the outgoing renderer until that opaque
// entry advances, or until the ordinary commit interval has passed.
async function settleEdit(seat: Seat, source: Source, context: WindowContext) {
  const { guest, edited } = seat
  if (typeof edited !== 'number' || !guest || guest.isDestroyed() || Date.now() - edited >= 1500) return
  const history = guest.navigationHistory
  const index = history.getActiveIndex()
  if (index < 0 || !history.length()) return
  const start = history.getEntryAtIndex(index)?.pageState
  while (
    Date.now() - edited < 1500 &&
    !guest.isDestroyed() &&
    !context.window.isDestroyed() &&
    canFocusChild(context.window) &&
    guest.getURL() === source.url &&
    history.getActiveIndex() === index &&
    history.getEntryAtIndex(index)?.pageState === start
  )
    await delay(42)
}
function tracked(ctx: WindowContext) {
  return (
    ctx.options.mode === 'browser' ||
    (nativeEnabled(ctx) && (ctx.options.mode === 'little' || ctx.options.mode === 'blank'))
  )
}
function seats(store: WorkspaceStore) {
  const group = owners.get(store) ?? new Map<string, Seat>()
  owners.set(store, group)
  return group
}

// A move into a different sidebar must reparent each live widget before
// either the outgoing tab or its entire window can be destroyed. Rotate
// the control token now and give it to the receiving shell only after that
// shell asks to mount the same page in the same Profile.
export function canMovePage(ctx: WindowContext, page: Source) {
  const seat = owners.get(ctx.store)?.get(page.pageId)
  if (
    !seat ||
    (seat.context !== ctx &&
      !(ctx.options.mode === 'browser' && seat.context.options.mode === 'browser')) ||
    seat.context.window.isDestroyed() ||
    seat.source.profileId !== page.profileId ||
    !nativeEnabled(ctx) ||
    ctx.window.isDestroyed()
  )
    return false
  const guest = seat.guest
  return (
    !!guest &&
    !guest.isDestroyed() &&
    !guest.isCrashed() &&
    (guest.getURL() === page.url || (!guest.getURL() && seat.source.url === page.url))
  )
}
export function stagePages(ctx: WindowContext, target: WindowContext, pages: Source[]) {
  if (!pages.length) return true
  const group = owners.get(ctx.store)
  if (!group) return false
  const incoming = seats(target.store)
  // Validate the entire group before removing even one split pane. The
  // destination had to commit the new sidebar for sameDocument to check it.
  const moves = new Map<string, () => void>()
  for (const page of pages) {
    const seat = group.get(page.pageId)
    if (!seat?.guest || !canMovePage(ctx, page) || !sameDocument(target, page)) return false
    if (incoming !== group && incoming.has(page.pageId)) return false
    const attach = prepareNativeMove(seat.guest, target)
    if (!attach || moves.has(page.pageId)) return false
    moves.set(page.pageId, () => {
      const native = attach()
      group.delete(page.pageId)
      seat.context = target
      seat.arriving = { native, url: page.url }
      incoming.set(page.pageId, seat)
    })
  }
  for (const move of moves.values()) move()
  return true
}
function resumeNative(context: WindowContext, source: Source, guest: WebContents, native: PageKey) {
  send(context, 'guestReady', {
    pageId: source.pageId,
    profileId: source.profileId,
    id: guest.id,
    fileURL: documentLocation(context, source.url, source.profileId),
    tabZoom: tabZoom(guest),
    autoDiscardable: autoDiscardable(guest),
  })
  send(context, 'guestAudio', {
    pageId: source.pageId,
    id: guest.id,
    audible: guest.isCurrentlyAudible(),
  })
  return { resumed: true, native }
}

// Chromium creates a child synchronously, before the sidebar can select
// its new tab. Only that window, profile, page id and initial URL can
// claim it. No tab state or document data crosses the IPC boundary.
export function stageChild(
  context: WindowContext,
  source: Source,
  native: PageKey,
  peekSource?: Source,
) {
  seats(context.store).set(source.pageId, {
    context,
    source,
    arriving: { native, url: source.url, child: true, peekSource },
  })
}

// Peek lives in one window's transient state. It has no entry in the
// shared tab map until promotion. Match its original page instead, while
// retaining the child's exact window, Profile, page id and URL checks.
function ownsPeekSource(ctx: WindowContext, opener: Source | undefined, child: Source) {
  if (!opener || child.profileId !== opener.profileId || !ownsPage(ctx, opener)) return false
  const parent = findPage(ctx.store.data, opener.pageId)
  if (!parent || parent.tab.sleeping) return false
  const pos = locate(ctx.store.data, parent.tab.id, ctx.state.spaceId)
  return !!pos && spaceById(ctx.store.data, pos.spaceId).profileId === child.profileId
}

export async function reservePage(context: WindowContext, source: Source) {
  const { store, window } = context
  if (window.isDestroyed()) return null
  const group = seats(store)
  const prior = group.get(source.pageId)
  if (
    prior?.arriving &&
    prior.context === context &&
    prior.guest &&
    !prior.guest.isDestroyed() &&
    prior.source.profileId === source.profileId &&
    prior.arriving.url === source.url &&
    (sameDocument(context, source) ||
      ownsPeekSource(context, prior.arriving.peekSource, source) ||
      (context.options.mode === 'little' &&
        context.options.profileId === source.profileId &&
        context.initialChildId === source.pageId &&
        context.state.little?.id === source.pageId &&
        context.state.little.url === source.url))
  ) {
    const { native, child } = prior.arriving
    if (context.initialChildId === source.pageId) delete context.initialChildId
    prior.arriving = undefined
    return { ...resumeNative(context, source, prior.guest, native), resumed: !child }
  }
  if (!tracked(context)) return { resumed: false }
  const seat: Seat = { context, source }
  if (prior && prior.context !== context && !prior.context.window.isDestroyed()) {
    if (!canFocusChild(window) || !sameDocument(context, source)) return null
    if (
      prior.guest &&
      !prior.guest.isDestroyed() &&
      prior.source.profileId === source.profileId &&
      prior.guest.getURL() === source.url
    ) {
      const native = moveNativePage(prior.guest, context)
      if (native) {
        send(prior.context, 'yieldPage', { id: source.pageId, profileId: source.profileId })
        prior.context = context
        prior.arriving = undefined
        return resumeNative(context, source, prior.guest, native)
      }
    }
    if (prior.edited && prior.guest) {
      if (!(await confirmHandoff(prior.guest, context))) return null
      await settleEdit(prior, source, context)
    }
    const positions =
      prior.played && prior.guest ? await readPlayback(prior.guest, source.url) : undefined
    if (
      window.isDestroyed() ||
      !canFocusChild(window) ||
      !sameDocument(context, source) ||
      group.get(source.pageId) !== prior
    )
      return null
    seat.handoff = transfer(source, prior)
    if (positions && seat.handoff) seat.handoff.playback = positions
    prior.handoff = undefined
    send(prior.context, 'yieldPage', { id: source.pageId, profileId: prior.source.profileId })
    if (prior.guest && !prior.guest.isDestroyed()) prior.guest.setAudioMuted(true)
  }
  group.set(source.pageId, seat)
  // A window may close or select another page before the webview attaches.
  setTimeout(() => {
    if (group.get(source.pageId) === seat && !seat.guest) group.delete(source.pageId)
    seat.handoff = undefined
    seat.pendingPlayback = undefined
  }, 5000).unref()
  return { resumed: !!seat.handoff }
}
// Read-only access to one saved page. Use the browser's ownership table
// so a Preview cannot pick another tab merely because its host matches.
export function previewGuest(context: WindowContext, pageId: string, profileId: string) {
  const seat = owners.get(context.store)?.get(pageId)
  if (
    !seat ||
    seat.context.options.mode !== 'browser' ||
    seat.source.profileId !== profileId ||
    seat.guest?.isDestroyed()
  )
    return
  return seat.guest
}

export function ownsPage(context: WindowContext, source: Source) {
  if (!tracked(context)) return true
  const seat = owners.get(context.store)?.get(source.pageId)
  return seat?.source === source && seat.context === context
}
export function attachPage(context: WindowContext, source: Source, guest: WebContents) {
  const group = owners.get(context.store)
  const seat = group?.get(source.pageId)
  if (!group || !seat || seat.source !== source) return
  seat.guest = guest
  guest.ipc.on('arc:edited', (event) => {
    if (!guest.isDestroyed() && event.senderFrame === guest.mainFrame) seat.edited = Date.now()
  })
  guest.on('media-started-playing', () => {
    seat.played = true
  })
  seat.pendingPlayback = seat.handoff?.playback
  if (seat.pendingPlayback)
    guest.once('dom-ready', () => {
      const playback = seat.pendingPlayback
      seat.pendingPlayback = undefined
      if (playback && group.get(source.pageId) === seat && sameDocument(context, source)) {
        seat.played = true
        resumePlayback(guest, source.url, playback)
      }
    })
  whenMainCommit(guest, (url) => {
    seat.played = undefined
    const edited = seat.handoff?.edited && url === source.url
    if (edited) resumeEdit(guest)
    seat.edited = edited ? 'restored' : undefined
    seat.handoff = undefined
  })
  guest.once('destroyed', () => {
    const current = owners.get(seat.context.store)
    if (current?.get(source.pageId) === seat) current.delete(source.pageId)
  })
  // A second switch can race the first navigation. Hold the in-flight
  // entry until commit so it can travel to the final foreground window.
  return seat.handoff && sameDocument(context, source) ? seat.handoff : undefined
}
export function forgetTransfers(context: WindowContext, profileId: string) {
  for (const seat of owners.get(context.store)?.values() ?? []) {
    if (seat.source.profileId === profileId) {
      seat.handoff = undefined
      seat.pendingPlayback = undefined
    }
  }
}
