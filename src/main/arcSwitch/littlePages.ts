import {
  dict,
  list,
  pairs,
  string,
  unwrap,
  type TabIconReader,
  savedTab,
  windowContext,
  type Dict,
} from '../../shared/arcFormat'
import { activityDirectory, label } from './files'
import { activeItem, arcMillis, itemKey } from './layout'
import { webURL } from '../../shared/webURL'

export type LittlePage = {
  window: string
  item: string
  machine: string
  url: string
  title: string
  when: number
  muted: boolean
  favicon?: string
}

export function savedIdentifier(raw: unknown) {
  const value = unwrap(raw)
  if (value !== raw && Object.keys(dict(raw)).length !== 1) return ''
  if (typeof value !== 'string' && Object.keys(dict(value)).length !== 1) return ''
  const id = string(value) || string(dict(value).rawValue)
  return id && id.length <= 256 && !/[\p{Cc}\p{Bidi_Control}]/u.test(id) ? itemKey(id) : ''
}

export function littleProfile(value: unknown) {
  const raw = dict(value)
  const type = Object.keys(raw)
  if (type.length !== 1 || !['custom', 'default'].includes(type[0])) return
  const name = activityDirectory(raw)
  if (!name) return
  const custom = dict(unwrap(raw.custom))
  if (otherContext(custom) || (custom.machineID != null && typeof custom.machineID !== 'string')) return
  return { name, machine: string(custom.machineID) }
}
function otherContext(row: Dict) {
  return (
    (row.isIncognito != null && row.isIncognito !== false) ||
    (row.isPrivate != null && row.isPrivate !== false) ||
    [
      row,
      row.containerType,
      row.sidebarContext,
      row.windowContents,
      row.contents,
      row.windowContentsState,
    ].some(windowContext)
  )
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

function readPage(container: Dict, row: Dict, window: string, readIcon?: TabIconReader) {
  const style = dict(unwrap(row.style))
  const state = dict(unwrap(style.little))
  const session = dict(unwrap(state.session))
  const source = unwrap(session.entryPoint)
  if (
    Object.keys(style).length !== 1 ||
    !style.little ||
    state.modalState != null ||
    source === 'browserPopup' ||
    Object.hasOwn(dict(source), 'browserPopup') ||
    windowContext(source) ||
    otherContext(state) ||
    otherContext(session) ||
    otherContext(dict(style.little)) ||
    otherContext(row) ||
    otherContext(container)
  )
    return
  const spaceId = savedIdentifier(row.focusedSpaceID)
  const spaces = index(container.spaces)
  const space = spaces?.get(spaceId)
  if (!space || spaces?.size !== 1 || otherContext(space)) return
  const profile = littleProfile(space.profile)
  const owner = littleProfile(state.profile)
  if (!profile || !owner || profile.name !== owner.name || profile.machine !== owner.machine) return
  const sections = new Set<string>()
  for (const raw of [space.newContainerIDs, space.containerIDs]) {
    if (Array.isArray(raw) && raw.length % 2) return
    for (const [key, value] of pairs(raw)) {
      if (key === 'unpinned' || Object.hasOwn(dict(key), 'unpinned'))
        sections.add(savedIdentifier(value))
    }
  }
  if (sections.size !== 1) return
  const [sectionId] = sections
  const items = index(container.items)
  const section = items?.get(sectionId)
  if (!section || otherContext(section)) return
  const group = dict(unwrap(dict(section.data).itemContainer))
  if (group.containerType != null) {
    const type = dict(group.containerType)
    if (Object.keys(type).length !== 1 || savedIdentifier(type.spaceItems) !== spaceId) return
  }
  const children = list(section.childrenIds).map(savedIdentifier)
  const content = row.contents ?? row.windowContentsState ?? row.windowContents
  const active = activeItem(row) || (content == null && children.length === 1 ? children[0] : '')
  if (!active || children.filter((id) => id === active).length !== 1) return
  const item = items?.get(active)
  if (
    !item ||
    otherContext(item) ||
    (item.parentID != null && savedIdentifier(item.parentID) !== sectionId)
  )
    return
  const data = dict(item.data)
  if (Object.keys(data).length !== 1 || !data.tab) return
  const tab = dict(unwrap(data.tab))
  if (otherContext(tab)) return
  const saved = savedTab(tab)
  const raw = string(saved.url).trim()
  const url = raw.length <= 32768 && !/[\p{Cc}\p{Bidi_Control}]/u.test(raw) && webURL(raw)
  if (!url) return
  const page: LittlePage = {
    item: active,
    window,
    machine: profile.machine,
    url: url.href,
    title: label(saved.title ?? item.title),
    when: arcMillis(tab.timeLastActiveAt) || arcMillis(item.createdAt) || arcMillis(session.startTime),
    muted: saved.muted,
  }
  const icon = readIcon?.(tab, active)
  if (icon) page.favicon = icon
  return { directory: profile.name, page }
}

// Keep these wholly separate from the regular sidebar. The choice to
// recover an open page needs two independent records in the same snapshot.
export function readLittlePages(sidebar: Dict, saved: Dict, readIcon?: TabIconReader) {
  const pages = new Map<string, LittlePage[]>()
  const records = list(sidebar.containers)
  const windows = list(saved.windows)
  if (
    otherContext(sidebar) ||
    otherContext(saved) ||
    !windows.length ||
    !records.length ||
    windows.length > 2048 ||
    records.length > 4096 ||
    records.length % 2
  )
    return pages
  const byId = new Map<string, Dict>()
  const repeated = new Set<string>()
  const containers = new Map<string, Dict>()
  let global = 0
  for (const [key, value] of pairs(records)) {
    const scope = dict(key)
    if (key === 'global' || Object.hasOwn(scope, 'global')) {
      if (windowContext(key) || otherContext(dict(value))) return pages
      global++
      continue
    }
    const fields = Object.keys(scope)
    for (const field of fields) {
      const id = savedIdentifier(scope[field])
      if (!id) continue
      if (containers.has(id) || fields.length !== 1 || field !== 'littleBrowser') repeated.add(id)
      else containers.set(id, dict(value))
    }
  }
  if (global !== 1) return pages
  for (const entry of windows) {
    const row = dict(entry)
    const id = savedIdentifier(row.id ?? row.windowID)
    if (!id) continue
    if (byId.has(id) || (row.windowID !== undefined && id !== savedIdentifier(row.windowID)))
      repeated.add(id)
    else byId.set(id, row)
  }
  for (const [id, row] of byId) {
    const container = containers.get(id)
    if (!container || repeated.has(id)) continue
    const result = readPage(container, row, id, readIcon)
    if (!result) continue
    const group = pages.get(result.directory) ?? []
    group.push(result.page)
    pages.set(result.directory, group)
  }
  return pages
}
