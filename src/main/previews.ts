import { whenMoved, whenMainNavigation } from './windows'
import type { WebContents } from 'electron'
import type { Requests } from '../shared/bridge'
import { findPage, locate, spaceById } from '../shared/workspace'
import { paintedFrame } from './paint'
import { webURL } from '../shared/urls'
import { windows, type WindowContext } from './windows'
import type { WorkspaceStore } from './storage'

type Source = Requests['prepareGuest'][0]
interface Preview {
  url: string
  profileId: string
  data: string
}
interface Entry {
  source: Source
  context: WindowContext
  contents: WebContents
  visible: boolean
  timer?: NodeJS.Timeout
  pending?: Promise<void>
  last?: number
  epoch: number
}
const guests = new Map<number, Entry>()
// A private or standalone workspace gets its own cache. No screen or
// application window capture is involved, only the guest's document.
const cache = new WeakMap<WorkspaceStore, Map<string, Preview>>()

function valid(ctx: WindowContext, pageId: string, profileId: string, url: string) {
  const data = ctx.store.data
  const item = findPage(data, pageId)
  if (!item || item.tab.sleeping || item.page.url !== url) return false
  const location = locate(data, item.tab.id, ctx.state.spaceId)
  return Boolean(location && spaceById(data, location.spaceId).profileId === profileId)
}

async function capture(entry: Entry) {
  const {
    source: { pageId, profileId },
    context,
    contents,
    epoch,
  } = entry
  if (contents.isDestroyed() || contents.isLoadingMainFrame() || context.window.isDestroyed()) return
  const url = contents.getURL()
  if (!webURL(url) || !valid(context, pageId, profileId, url)) return
  const allowed = () =>
    entry.epoch === epoch && !context.window.isDestroyed() && valid(context, pageId, profileId, url)
  try {
    const image = await paintedFrame(contents, allowed)
    if (
      image.isEmpty() ||
      contents.isDestroyed() ||
      entry.epoch !== epoch ||
      contents.getURL() !== url ||
      context.window.isDestroyed() ||
      !valid(context, pageId, profileId, url)
    )
      return
    const { width, height } = image.getSize()
    const factor = Math.min(630 / width, 480 / height, 1)
    if (!width || !height) return
    const small = image.resize({
      width: Math.max(1, Math.round(width * factor)),
      height: Math.max(1, Math.round(height * factor)),
      quality: 'good',
    })
    const data = 'data:image/jpeg;base64,' + small.toJPEG(82).toString('base64')
    const store = cache.get(context.store) ?? new Map<string, Preview>()
    cache.set(context.store, store)
    store.delete(pageId)
    store.set(pageId, { url, profileId, data })
    while (store.size > 40) store.delete(store.keys().next().value!)
    entry.last = Date.now()
  } catch {
    // No surface yet, a closing guest, or a navigation in progress. The
    // next paint can still supply a preview.
  }
}

function refresh(entry: Entry) {
  if (!entry.pending)
    entry.pending = capture(entry).finally(() => {
      entry.pending = undefined
    })
  return entry.pending
}
function schedule(entry: Entry, delay: number) {
  clearTimeout(entry.timer)
  if (entry.visible)
    entry.timer = setTimeout(async () => {
      entry.timer = undefined
      const epoch = entry.epoch
      await refresh(entry)
      // A fast load can finish before the embedder marks the page
      // visible. A dropped initial capture needs one later opportunity.
      if (
        delay !== 1350 &&
        entry.visible &&
        entry.epoch === epoch &&
        !entry.timer &&
        !cache.get(entry.context.store)?.has(entry.source.pageId)
      )
        schedule(entry, 1350)
    }, delay)
}

export function watchPreview(
  context: WindowContext,
  contents: WebContents,
  source: Source,
  resuming: boolean,
) {
  const id = contents.id
  const entry: Entry = { context, contents, source, visible: false, epoch: 0 }
  whenMoved(contents, (next) => {
    if (context.store !== next.store) {
      entry.epoch++
      entry.last = undefined
      clearTimeout(entry.timer)
      entry.timer = undefined
      const previous = cache.get(context.store)
      const saved = previous?.get(source.pageId)
      previous?.delete(source.pageId)
      if (saved && valid(next, source.pageId, saved.profileId, saved.url)) {
        const target = cache.get(next.store) ?? new Map<string, Preview>()
        cache.set(next.store, target)
        target.set(source.pageId, saved)
        while (target.size > 40) target.delete(target.keys().next().value!)
      }
    }
    context = next
    entry.context = next
  })
  guests.set(id, entry)
  whenMainNavigation(contents, (event) => {
    entry.epoch++
    clearTimeout(entry.timer)
    entry.timer = undefined
    entry.last = undefined
    if (!event.isSameDocument && !(resuming && event.url === source.url))
      cache.get(context.store)?.delete(source.pageId)
    resuming = false
  })
  contents.on('did-finish-load', () => schedule(entry, 350))
  contents.on('did-stop-loading', () => {
    if (!entry.last && !entry.pending && !entry.timer) schedule(entry, 350)
  })
  contents.on('did-navigate-in-page', (_event, _url, main) => {
    if (main) schedule(entry, 450)
  })
  contents.ipc.on('arc:position', () => schedule(entry, 650))
  contents.once('destroyed', () => {
    guests.delete(id)
    clearTimeout(entry.timer)
    entry.epoch++
    const saved = cache.get(context.store)?.get(source.pageId)
    if (saved && !valid(context, source.pageId, saved.profileId, saved.url))
      cache.get(context.store)?.delete(source.pageId)
  })
}

export function setPreviewVisible(id: number, visible: boolean) {
  const entry = guests.get(id)
  if (!entry || entry.visible === visible) return
  if (!visible && Date.now() - (entry.last ?? 0) > 1000) void refresh(entry)
  entry.visible = visible
  schedule(entry, 320)
}
export function clearPreviews(ctx: WindowContext, profileId: string, urls?: Set<string>) {
  for (const entry of guests.values()) {
    if (entry.context.library !== ctx.library || entry.source.profileId !== profileId) continue
    entry.epoch++
    clearTimeout(entry.timer)
  }
  const related = new Set([ctx.store])
  for (const peer of windows.values()) if (peer.library === ctx.library) related.add(peer.store)
  for (const workspace of related) {
    const store = cache.get(workspace)
    if (store)
      for (const [key, saved] of store)
        if (saved.profileId === profileId && (!urls || urls.has(saved.url))) store.delete(key)
  }
}
export async function previews(ctx: WindowContext, { ids, refreshVisible }: Requests['previews'][0]) {
  const requested = new Set(ids.slice(0, 24))
  if (refreshVisible) {
    const active = [...guests.values()].filter(
      (g) => g.visible && g.context === ctx && requested.has(g.source.pageId),
    )
    await Promise.all(active.map(refresh))
  }
  const previews: Record<string, string> = {}
  const store = cache.get(ctx.store)
  if (store)
    for (const id of requested) {
      const saved = store.get(id)
      if (!saved) continue
      if (!valid(ctx, id, saved.profileId, saved.url)) {
        store.delete(id)
        continue
      }
      previews[id] = saved.data
    }
  return previews
}

// A visible page shared between regular windows needs legible type at pane
// size. Send one still directly to the other selected copy. Never put it in
// the switcher's thumbnail cache or keep a feed of the owning window.
export async function sharedTabFrame(ctx: WindowContext, { pageId, profileId, url }: Source) {
  if (ctx.options.mode !== 'browser' || !webURL(url)) return
  const entry = [...guests.values()].find(
    (g) =>
      g.source.pageId === pageId &&
      g.source.profileId === profileId &&
      g.context.store === ctx.store &&
      g.context !== ctx &&
      g.visible,
  )
  if (!entry) return
  const { contents, context, epoch } = entry
  const allowed = () => {
    if (
      entry.context !== context ||
      context.options.mode !== 'browser' ||
      ctx.window.isDestroyed() ||
      context.window.isDestroyed() ||
      entry.epoch !== epoch ||
      !entry.visible ||
      contents.isDestroyed() ||
      contents.getURL() !== url ||
      contents.isLoadingMainFrame()
    )
      return false
    const active = ctx.state.activePageId
    const tab = active && findPage(ctx.store.data, active)?.tab
    return !!tab && tab.pages.some((page) => page.id === pageId) && valid(ctx, pageId, profileId, url)
  }
  if (!allowed()) return
  try {
    const frame = await paintedFrame(contents, allowed)
    if (!allowed() || frame.isEmpty()) return
    const { width, height } = frame.getSize()
    if (!width || !height) return
    // Keep fine text lossless at common laptop sizes. Bound the scratch
    // bitmap and IPC size on external displays and ultrawide desktops.
    const factor = Math.min(1, 3200 / width, 2400 / height)
    const image =
      factor < 1
        ? frame.resize({
            width: Math.max(1, Math.round(width * factor)),
            height: Math.max(1, Math.round(height * factor)),
            quality: 'best',
          })
        : frame
    const lossless = width * height <= 2_500_000
    return lossless ? image.toDataURL() : 'data:image/jpeg;base64,' + image.toJPEG(96).toString('base64')
  } catch {
    // A window can take the page back while the compositor is drawing.
    return
  }
}
