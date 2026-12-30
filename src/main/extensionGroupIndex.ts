import type { Session, WebContents } from 'electron'
import { hasExtensionPermission } from './extensionPermissions'
import { setGroupFolded } from '../shared/folderListing'
import type { TodayGroup } from '../shared/types'
import type { WindowContext } from './windows'
import { extensionHost } from './extensionHost'

export type ListedGroup = {
  info: chrome.tabGroups.TabGroup & { shared: false }
  group: TodayGroup
  spaceId: string
  first: WebContents
  index: number
  context: WindowContext
}
const windows = new WeakMap<WindowContext, Map<Session, Map<string, ListedGroup>>>()
let nextGroupId = 1

// Native views are reparented synchronously, one pane at a time. Treat
// the entire header as detached as soon as the first pane leaves. Keep
// its API ID in the receiver without ever reusing the workspace key.
const transfers = new WeakMap<Session, { source: ListedGroup; target: WindowContext }>()
export function transferGroup(
  ses: Session,
  source: ListedGroup,
  target: WindowContext,
  move: () => boolean,
) {
  if (transfers.has(ses)) return false
  const layout = target.state.layout
  const id = source.group.id
  const wasFolded = layout.foldedGroups?.[id] === true
  setGroupFolded(layout, id, source.info.collapsed)
  transfers.set(ses, { source, target })
  let done = false
  try {
    done = move()
    return done
  } finally {
    transfers.delete(ses)
    if (!done) setGroupFolded(layout, id, wasFolded)
  }
}

export function dropGroupIndex(ses: Session, context: WindowContext) {
  const groups = windows.get(context)
  groups?.delete(ses)
  if (groups && !groups.size) windows.delete(context)
}

export function listedGroups(ses: Session, context: WindowContext) {
  return windows.get(context)?.get(ses)?.values() ?? []
}

function send(
  ses: Session,
  event: 'onCreated' | 'onUpdated' | 'onRemoved' | 'onMoved',
  entry: ListedGroup,
) {
  const router = extensionHost(ses)?.ctx?.router
  if (!router) return
  for (const extension of ses.extensions.getAllExtensions())
    if (hasExtensionPermission(ses, extension, 'tabGroups')) {
      try {
        router.sendEvent(extension.id, 'tabGroups.' + event, entry.info)
      } catch {
        // A worker can stop during a sidebar edit.
      }
    }
}

export function groupLayoutChanged(context: WindowContext) {
  const live = windows.get(context)
  if (!live) return
  for (const [ses, entries] of live)
    for (const entry of entries.values()) {
      const collapsed = context.state.layout.foldedGroups?.[entry.group.id] === true
      if (entry.info.collapsed === collapsed) continue
      entry.info = { ...entry.info, collapsed }
      send(ses, 'onUpdated', entry)
    }
}

// Numbers belong to live groups in one window and one Profile. Never
// expose durable workspace keys, sleeping-only groups or hidden folders.
export function scanGroups(ses: Session, context: WindowContext, moved?: Set<string>) {
  const all = windows.get(context) ?? new Map<Session, Map<string, ListedGroup>>()
  const old = all.get(ses)
  const transfer = transfers.get(ses)
  const seen = new Map<string, ListedGroup>()
  const moves = new Set<string>()
  return {
    visit(group: TodayGroup, spaceId: string, first: WebContents, index: number, pageId: string) {
      const moving = transfer?.source.group.id === group.id ? transfer : undefined
      if (moving?.source.context === context) return moving.source.info.id
      const key = JSON.stringify([spaceId, group.id])
      if (moved?.has(pageId)) moves.add(key)
      const assigned = seen.get(key)
      if (assigned) return assigned.info.id
      const previous = old?.get(key)
      const info = {
        id: previous?.info.id ?? (moving?.target === context ? moving.source.info.id : nextGroupId++),
        windowId: context.window.id,
        title: group.unnamed ? '' : group.title,
        color: group.color ?? 'grey',
        collapsed: context.state.layout.foldedGroups?.[group.id] === true,
        shared: false as const,
      }
      seen.set(key, { info, group, spaceId, first, index, context })
      return info.id
    },
    finish() {
      if (!old && !seen.size) return
      if (seen.size) all.set(ses, seen)
      else all.delete(ses)
      if (all.size) windows.set(context, all)
      else windows.delete(context)
      if (old) for (const [key, entry] of old) if (!seen.has(key)) send(ses, 'onRemoved', entry)
      for (const [key, entry] of seen) {
        const previous = old?.get(key)
        if (!previous) {
          send(ses, 'onCreated', entry)
          if (transfer?.target === context && entry.info.id === transfer.source.info.id)
            send(ses, 'onUpdated', entry)
        } else {
          const a = previous.info,
            b = entry.info
          if (a.title !== b.title || a.color !== b.color || a.collapsed !== b.collapsed)
            send(ses, 'onUpdated', entry)
          if (moves.has(key) && entry.index !== previous.index && entry.first === previous.first)
            send(ses, 'onMoved', entry)
        }
      }
    },
  }
}
