import {
  dict,
  iconFor,
  list,
  pairs,
  string,
  unwrap,
  type TabIconReader,
  savedTab,
  sidebarItemId,
  type Dict,
} from '../../shared/arcFormat'
import { sectionOwner } from '../../shared/arcContainers'
import { savedDirectory, savedOwner, unboxProfile } from '../../shared/arcProfile'
import { label } from './files'
import { forEachSavedWindow, arcMillis, itemKey, restrictedContext } from './layout'
import { webURL } from '../../shared/webURL'

export type WindowPage = {
  window: string
  item: string
  machine: string
  url: string
  title: string
  when: number
  muted: boolean
  name?: string
  icon?: string
  unread?: true
  referrer?: string
  pane?: import('../../shared/types').PaneLabel
  favicon?: string
}

export function savedIdentifier(raw: unknown) {
  return itemKey(sidebarItemId(raw))
}

export function windowProfile(value: unknown) {
  const raw = dict(value)
  const type = Object.keys(raw)
  if (type.length !== 1 || !['custom', 'initial', 'default'].includes(type[0])) return
  const name = savedDirectory(raw)
  if (!name) return
  const custom = dict(unwrap(raw.custom))
  if (otherContext(custom) || (custom.machineID != null && typeof custom.machineID !== 'string')) return
  return { name, machine: string(custom.machineID) }
}
export function otherContext(row: Dict) {
  return [
    row,
    row.kind,
    row.windowKind,
    row.containerType,
    row.sidebarContext,
    row.windowContents,
    row.contents,
    row.windowContentsState,
    row.browserContext,
  ].some(restrictedContext)
}

// Swift dictionaries repeat the key in each record. A different or repeated
// ID cannot establish ownership, even if it would otherwise be the only hit.
function index(raw: unknown) {
  const rows = new Map<string, Dict>()
  if (Array.isArray(raw) && (raw.length % 2 || raw.length > 4096)) return
  for (const [k, v] of pairs(raw)) {
    const id = savedIdentifier(k)
    const row = dict(v)
    if (
      !id ||
      rows.has(id) ||
      (row.id !== undefined && savedIdentifier(row.id) !== id) ||
      rows.size >= 2048
    )
      return
    rows.set(id, row)
  }
  return rows
}

type Owner = NonNullable<ReturnType<typeof windowProfile>>

export function sameOwner(profile: Owner, ...records: Dict[]) {
  const name = savedOwner(...records)
  if (name !== undefined && name !== profile.name) return false
  for (const row of records) {
    for (const value of [row.profile, row.profileID]) {
      const tag = dict(unboxProfile(value))
      const raw = Object.hasOwn(tag, 'profile') ? dict(unboxProfile(tag.profile)) : tag
      const machine = dict(unboxProfile(raw.custom ?? raw)).machineID
      if (machine !== undefined && machine !== profile.machine) return false
    }
  }
  return true
}

// Neither a web popup nor a modal surface should be reopened as a normal tab.
// Older windows may omit the entire session, but any explicit context must agree.
export function temporarySession(row: Dict, state: Dict, profile: Owner) {
  const raw = unboxProfile(state.session)
  const session = dict(raw)
  const source = unboxProfile(session.entryPoint)
  const entry = dict(source)
  if (
    row.modalState != null ||
    state.modalState != null ||
    (state.session != null && raw !== session) ||
    (session.entryPoint != null && source === undefined) ||
    otherContext(session) ||
    otherContext(entry) ||
    restrictedContext(source) ||
    source === 'browserPopup' ||
    entry.rawValue === 'browserPopup' ||
    Object.hasOwn(entry, 'browserPopup') ||
    !sameOwner(profile, state, session, entry)
  )
    return
  return session
}

function unpinnedKey(raw: unknown, window: string) {
  const value = unboxProfile(raw)
  if (value === true || value === 'shared') return true
  const tag = dict(value)
  if (tag !== value) return false
  const keys = Object.keys(tag)
  if (!keys.length) return true
  if (keys.length !== 1) return false
  if (keys[0] === 'shared') {
    const shared = unboxProfile(tag.shared)
    return shared === true || (shared === dict(shared) && !Object.keys(dict(shared)).length)
  }
  if (keys[0] !== 'desktop') return false
  const scope = dict(unboxProfile(tag.desktop))
  return !otherContext(scope) && savedIdentifier(scope.windowID) === window
}

export function windowSection(container: Dict, row: Dict, window: string) {
  if (otherContext(row) || otherContext(container)) return
  const spaceId = savedIdentifier(row.focusedSpaceID)
  const spaces = index(container.spaces)
  const space = spaces?.get(spaceId)
  if (!space || spaces?.size !== 1 || otherContext(space)) return
  const profile = windowProfile(space.profile)
  if (!profile || !sameOwner(profile, row, container, space)) return
  const sections = new Set<string>()
  for (const raw of [space.newContainerIDs, space.containerIDs]) {
    if (Array.isArray(raw) && raw.length % 2) return
    for (const [key, value] of pairs(raw)) {
      if (key !== 'unpinned') {
        const tag = dict(key)
        if (!Object.hasOwn(tag, 'unpinned')) continue
        if (Object.keys(tag).length !== 1 || !unpinnedKey(tag.unpinned, window)) return
      }
      sections.add(savedIdentifier(value))
    }
  }
  if (sections.size !== 1) return
  const [sectionId] = sections
  const items = index(container.items)
  const section = items?.get(sectionId)
  if (!section || otherContext(section)) return
  const data = dict(section.data)
  if (Object.keys(data).some((k) => k !== 'itemContainer')) return
  const inner = unboxProfile(data.itemContainer)
  const group = dict(inner)
  if (data.itemContainer != null && inner !== group) return
  const owner = sectionOwner(section)
  if (!owner || otherContext(group) || !sameOwner(profile, section, group)) return
  if (Object.keys(owner).length && savedIdentifier(owner.spaceItems) !== spaceId) return
  const raw = list(section.childrenIds)
  if (!items || !raw.length || raw.length > items.size) return
  const children = raw.map(savedIdentifier)
  if (children.includes('') || new Set(children).size !== children.length) return
  return { profile, items, children, sectionId }
}

export function windowPage(
  { profile, items, sectionId }: NonNullable<ReturnType<typeof windowSection>>,
  window: string,
  id: string,
  readIcon?: TabIconReader,
  startTime?: unknown,
) {
  const item = items.get(id)
  if (
    !item ||
    otherContext(item) ||
    (item.parentID != null && savedIdentifier(item.parentID) !== sectionId)
  )
    return
  const data = dict(item.data)
  if (Object.keys(data).length !== 1 || !data.tab) return
  // Reject mixed enum cases before reading the associated value. A
  // second field can mark the wrapper itself as private or override its owner.
  const value = unboxProfile(data.tab)
  const tab = dict(value)
  const savedInfo = unboxProfile(tab.pageInfoWhenSaved)
  const info = dict(savedInfo)
  if (
    value !== tab ||
    (tab.pageInfoWhenSaved != null && savedInfo !== info) ||
    otherContext(tab) ||
    otherContext(info) ||
    !sameOwner(profile, item, tab, info)
  )
    return
  const saved = savedTab(tab)
  const raw = string(saved.url).trim()
  const url = raw.length <= 32768 && !/[\p{Cc}\p{Bidi_Control}]/u.test(raw) && webURL(raw)
  if (!url) return
  const page: WindowPage = {
    item: id,
    window,
    machine: profile.machine,
    url: url.href,
    title: label(saved.title ?? item.title),
    when: arcMillis(tab.timeLastActiveAt) || arcMillis(item.createdAt) || arcMillis(startTime),
    muted: saved.muted,
  }
  const name = label(item.title)
  if (name && name !== page.title) page.name = name
  const custom = iconFor(item) || iconFor(tab)
  if (custom) page.icon = custom
  if ((item.isUnread ?? tab.isUnread) === true) page.unread = true
  const opener = savedIdentifier(tab.referrerID ?? item.referrerID)
  if (opener) page.referrer = opener
  const icon = readIcon?.(tab, id)
  if (icon) page.favicon = icon
  return page
}

// A temporary sidebar needs two independent records in the same snapshot.
// Even a window that cannot be restored (such as an incognito window) can
// invalidate another window's claim on the same identifier.
export function* matchedSidebars(sidebar: Dict, saved: Dict, kind: 'littleBrowser' | 'standalone') {
  const records = list(sidebar.containers)
  const windows = saved.windows
  if (
    otherContext(sidebar) ||
    otherContext(saved) ||
    !windows ||
    !records.length ||
    (Array.isArray(windows) ? windows.length : Object.keys(dict(windows)).length) > 2048 ||
    records.length > 4096 ||
    records.length % 2
  )
    return
  const byId = new Map<string, Dict>()
  const repeated = new Set<string>()
  const containers = new Map<string, Dict>()
  let global = 0
  for (const [key, value] of pairs(records)) {
    const scope = dict(key)
    if (key === 'global' || Object.hasOwn(scope, 'global')) {
      if (Object.keys(scope).length > 1 || otherContext(dict(value))) return
      global++
      continue
    }
    const fields = Object.keys(scope)
    for (const field of fields) {
      const id = savedIdentifier(scope[field])
      if (!id) continue
      if (containers.has(id) || fields.length !== 1 || field !== kind) repeated.add(id)
      else containers.set(id, dict(value))
    }
  }
  if (global !== 1) return
  forEachSavedWindow(saved, (entry, key) => {
    const row = dict(entry)
    const keys = [key, row.id, row.windowID].filter((v) => v !== undefined)
    const ids = new Set(keys.map(savedIdentifier))
    for (const id of ids) {
      if (!id) continue
      if (byId.has(id) || ids.size !== 1) repeated.add(id)
      else byId.set(id, row)
    }
  })
  for (const [id, row] of byId) {
    const container = containers.get(id)
    if (container && !repeated.has(id)) yield { container, row, id }
  }
}
