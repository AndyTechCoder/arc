import type { Extension, Session, WebContents } from 'electron'
import {
  changesToGroup,
  groupTitleMatches,
  planGroup,
  sameGroup,
  type GroupRequest,
} from '../shared/extensionGroups'
import { groupColor, nextGroupColor } from '../shared/groupColors'
import { tabById, uid } from '../shared/workspace'
import type { TabChange } from '../shared/bridge'
import { addExtensionMethod, extensionHost } from './extensionHost'
import type { WindowMethod } from './extensionTabMethods'
import { listedGroups } from './extensionGroupIndex'
import { groupMoveOrder, moveGroupToWindow } from './extensionGroupMove'
import { trackExtensionPermission } from './extensionPermissions'
import { extensionRows } from './extensionTabs'
import type { WindowContext } from './windows'

export function bindGroups(
  ses: Session,
  candidates: () => WindowContext[],
  inWindow: WindowMethod,
  change: (guest: WebContents, details: TabChange, check?: () => void) => Promise<void>,
  enqueue: <T>(fn: () => Promise<T>) => Promise<T>,
) {
  function all() {
    return candidates().flatMap((c) => Array.from(listedGroups(ses, c)))
  }
  function lookup(id: unknown) {
    const found = all().find((g) => g.info.id === id)
    if (!found) throw Error('Unknown tab group.')
    return found
  }
  function registered(ext: Extension) {
    const active = ses.extensions.getExtension(ext.id)
    if (!active || active.path !== ext.path || active.version !== ext.version)
      throw Error('This extension is unavailable.')
    return active
  }
  const { access } = trackExtensionPermission(ses, 'tabGroups')
  function edit<T>(ext: Extension, run: (check: () => void) => Promise<T>) {
    const { check } = access(ext)
    return enqueue(() => {
      check()
      return run(check)
    })
  }
  function checkTarget(context: WindowContext, current: WindowContext | undefined, value: unknown) {
    if (value !== undefined && (value === -2 ? current !== context : value !== context.window.id))
      throw Error('A tab group must stay in the same window.')
  }
  function liveRows(ids: unknown) {
    const requested = Array.isArray(ids) ? ids : [ids]
    const store = extensionHost(ses)?.ctx?.store
    if (
      !store ||
      !requested.length ||
      requested.length > store.tabs.size ||
      requested.some((id) => !Number.isSafeInteger(id) || id < 0) ||
      new Set(requested).size !== requested.length
    )
      throw Error('Invalid group selection.')
    const selected = new Set(requested)
    for (const context of candidates()) {
      const rows = extensionRows(ses, context).filter((s) => selected.has(s.guest.id))
      if (!rows.length) continue
      const { guest, position, profileId } = rows[0]
      const data = context.store.data
      const space = data.spaces.find((s) => s.id === position?.spaceId && s.profileId === profileId)
      if (
        !space ||
        rows.length !== requested.length ||
        rows.some((s) => s.pinned || s.position?.spaceId !== space.id)
      )
        break
      const tabs = new Set<string>()
      for (const row of rows) {
        const id = space.today[row.position!.index]
        const tab = tabById(data, id)
        if (!tab?.pages.some((p) => p.id === row.pageId)) throw Error('The tab moved.')
        tabs.add(id)
      }
      return { context, guest, spaceId: space.id, rows: [...tabs] }
    }
    throw Error('Choose live Today tabs from a single Space and window.')
  }
  async function commit(
    context: WindowContext,
    guest: WebContents,
    spaceId: string,
    request: GroupRequest,
    check?: () => void,
  ) {
    const data = context.store.data
    const space = data.spaces.find((s) => s.id === spaceId)
    const group = space && planGroup(data, space, request)
    if (!group) throw Error('The tab group changed.')
    await change(guest, { group }, check)
    check?.()
    const after = context.store.data
    const now = after.spaces.find((s) => s.id === spaceId && s.profileId === group.profileId)
    const { order, target, folded } = group
    if (
      !now ||
      context.window.isDestroyed() ||
      guest.isDestroyed() ||
      order?.after.some((id, i) => now.today[order.start + i] !== id) ||
      group.rows.some((id) => !sameGroup(tabById(after, id)?.todayGroup, target)) ||
      (target &&
        folded !== undefined &&
        folded !== (context.state.layout.foldedGroups?.[target.id] === true))
    )
      throw Error('The sidebar changed. Try again.')
    if (target) {
      const entry = Array.from(listedGroups(ses, context)).find(
        (e) => e.spaceId === spaceId && e.group.id === target.id,
      )
      if (!entry) throw Error('Unknown tab group.')
      return entry.info
    }
    return undefined
  }
  inWindow('tabs.group', (ext, current, raw) =>
    enqueue(async () => {
      registered(ext)
      const { groupId, tabIds, createProperties } = (raw ?? {}) as chrome.tabs.GroupOptions
      if (
        createProperties !== undefined &&
        (!createProperties ||
          typeof createProperties !== 'object' ||
          Array.isArray(createProperties) ||
          groupId !== undefined)
      )
        throw Error('Choose an existing group or create a new group.')
      const { guest, spaceId, context, rows } = liveRows(tabIds)
      checkTarget(context, current, createProperties?.windowId)
      const existing = groupId === undefined ? undefined : lookup(groupId)
      if (existing && (existing.context !== context || spaceId !== existing.spaceId))
        throw Error('Choose a group in the same Space.')
      const group = existing?.group ?? {
        id: uid(),
        title: 'Tab Group',
        unnamed: true as const,
        color: nextGroupColor(Array.from(listedGroups(ses, context), (g) => g.info.color)),
      }
      const result = await commit(context, guest, spaceId, {
        action: 'Group Tabs',
        group,
        rows,
        create: !existing,
      })
      return result!.id
    }),
  )
  addExtensionMethod(ses, 'tabs.ungroup', (ext, ids) =>
    enqueue(async () => {
      registered(ext)
      const { context, guest, spaceId, rows } = liveRows(ids)
      await commit(context, guest, spaceId, { action: 'Ungroup Tabs', rows })
    }),
  )
  addExtensionMethod(ses, 'tabGroups.get', (ext, id) => {
    access(ext)
    return lookup(id).info
  })
  inWindow('tabGroups.query', (ext, current, raw) => {
    access(ext)
    const { windowId, collapsed, color, title, shared } = (raw ?? {}) as chrome.tabGroups.QueryInfo & {
      shared?: boolean
    }
    if (
      (windowId !== undefined && !Number.isSafeInteger(windowId)) ||
      (color !== undefined && !groupColor(color)) ||
      (collapsed !== undefined && typeof collapsed !== 'boolean') ||
      (title !== undefined && (typeof title !== 'string' || title.length > 320)) ||
      (shared !== undefined && typeof shared !== 'boolean')
    )
      throw Error('Invalid tab group filter.')
    const wanted = windowId === -2 ? (current?.window.id ?? -1) : windowId
    return all()
      .map((g) => g.info)
      .filter(
        (g) =>
          (wanted === undefined || g.windowId === wanted) &&
          (color === undefined || g.color === color) &&
          (collapsed === undefined || g.collapsed === collapsed) &&
          (shared === undefined || g.shared === shared) &&
          (title === undefined || groupTitleMatches(g.title ?? '', title)),
      )
  })
  addExtensionMethod(ses, 'tabGroups.update', (ext, id, raw) =>
    edit(ext, async (check) => {
      const { group, spaceId, context, first } = lookup(id)
      return commit(
        context,
        first,
        spaceId,
        { action: 'Edit Tab Group', ...changesToGroup(raw, group) },
        check,
      )
    }),
  )
  inWindow('tabGroups.move', (ext, current, id, raw) =>
    edit(ext, async (check) => {
      const entry = lookup(id)
      const { group, spaceId, context, first } = entry
      const { index, windowId } = (raw ?? {}) as chrome.tabGroups.MoveProperties
      const target =
        windowId === undefined
          ? context
          : windowId === -2
            ? current
            : candidates().find((c) => c.window.id === windowId)
      if (!target) throw Error('No window with id: ' + windowId + '.')
      const ordered = groupMoveOrder(ses, target, entry.info.id, index)
      if (target !== context) return moveGroupToWindow(ses, entry, target, index)
      return commit(context, first, spaceId, { action: 'Move Tab Group', group, ordered, index }, check)
    }),
  )
}
