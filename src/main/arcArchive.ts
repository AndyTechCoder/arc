import {
  dict,
  list,
  string,
  unwrap,
  type TabIconReader,
  savedTab,
  sidebarDetail,
  windowContext,
  iconFor,
  splitLayout,
  type Dict,
} from '../shared/arcFormat'
import { arcCollection } from '../shared/arcCollection'
import { windowSidebar } from '../shared/arcContainers'
import { collectionLink } from '../shared/sharing'
import { originalSpace } from '../shared/arcRoutes'
import { sourceURL, webURL } from '../shared/urls'
import {
  switchDocument,
  switchLocalPage,
  switchPageName,
  switchWelcomePage,
  type ArcLocalPage,
} from '../shared/arcLocalPage'
import type { ArchiveEntry, ArchiveFolder, ID, Page, Position, Space, Workspace } from '../shared/types'
import {
  archiveLimit,
  archiveSize,
  MAX_PANES,
  pageFor,
  paneLabel,
  tabFor,
  uid,
} from '../shared/workspace'

interface ArchivedInfo {
  unread?: boolean
  name?: string
  icon?: string
  when: number
  auto: boolean
  cleared?: boolean
  parent?: { key: string; index: number }
}
interface ArchivedList extends ArchivedInfo {
  folder: string
  name: string
  open: boolean
  split?: never
}
interface ArchivedPage extends ArchivedInfo, ArcLocalPage {
  favicon?: string
  muted: boolean
  split?: ReturnType<typeof splitLayout> & { panes: ArchivedPage[] }
}
type ImportedRow = ArchivedPage | ArchivedList
interface Source {
  name: string
  original?: string
  little?: boolean
  rows: ImportedRow[]
}
export interface ArchivePlan {
  sources: Source[]
  skipped: number
}

function label(value: unknown) {
  return string(value)
    .replace(/[\p{Cc}\p{Bidi_Control}]+/gu, ' ')
    .trim()
    .slice(0, 512)
}

function location(raw: unknown) {
  const source = dict(raw)
  const space = unwrap(source.space)
  const id = string(unwrap(dict(space).id ?? dict(space).spaceID ?? space))
  const original = originalSpace(id)
  if (original) return { key: original, original, name: 'Space ' + original.slice(0, 8) }
  if (/^[\w-]{1,64}$/.test(id)) return { key: 'other:' + id, name: id }
  if (raw === 'littleArc' || Object.hasOwn(source, 'littleArc'))
    return { key: 'littleArc', name: 'Little Arc', little: true }
  if (raw === 'standaloneSidebar' || Object.hasOwn(source, 'standaloneSidebar'))
    return { key: 'standaloneSidebar', name: 'Blank Window' }
  return { key: 'unknown', name: 'Other tabs' }
}

function sourceID(value: unknown) {
  const id = string(unwrap(value))
  return /^[\w-]{1,128}$/.test(id) ? id : ''
}

function destination(entry: Dict) {
  if (entry.source != null) return location(entry.source)
  const legacy = entry.spaceID_legacy ?? entry.spaceID
  return location(legacy ? { space: legacy } : undefined)
}

type LinkedItem = {
  source: string
  parent?: string
  row?: ImportedRow
}
type FolderLink = { id: string; children: string[]; source: string; row: ArchivedList }
type Split = {
  id: string
  children: string[]
  source: string
  row: ArchivedInfo
  layout: Dict
}

// Match only complete, unambiguous trees within a single source. The
// order of archive records and their timestamps do not imply a split.
function joinChildren(
  groups: Map<string, Source>,
  items: Map<string, LinkedItem | null>,
  splits: Split[],
  folders: FolderLink[],
) {
  const claimed = new Set<string>()
  const repeated = new Set<string>()
  for (const group of [...splits, ...folders])
    for (const id of group.children) {
      if (claimed.has(id)) repeated.add(id)
      claimed.add(id)
    }
  const member = (child: string, parent: string, source: string) => {
    const entry = items.get(child)
    return entry &&
      entry.source === source &&
      !repeated.has(child) &&
      (entry.parent === undefined || entry.parent === parent)
      ? entry.row
      : undefined
  }
  const combined = new Set<ImportedRow>()
  let count = 0
  for (const { id, children, source, row, layout } of splits) {
    const group = groups.get(source)
    if (!group || !items.get(id) || source === 'unknown' || group.little) continue
    const panes: ArchivedPage[] = []
    for (const child of children) {
      const entry = member(child, id, source)
      if (!entry || 'folder' in entry || entry.split) break
      panes.push(entry)
    }
    if (panes.length !== children.length) continue
    const split = splitLayout(layout, children)
    for (const page of panes) combined.add(page)
    const active = panes[split.focused]
    const page = {
      ...row,
      url: active.url,
      title: active.title,
      muted: active.muted,
      split: { ...split, panes },
    }
    group.rows.push(page)
    items.get(id)!.row = page
    count++
  }
  if (count)
    for (const group of groups.values()) group.rows = group.rows.filter((page) => !combined.has(page))
  // A list can contain a mix of other lists, individual tabs and split
  // groups. Keep each row independent and link by a fresh local key.
  const parents = new Map<ImportedRow, { folder: ArchivedList; index: number }>()
  for (const { id, children, source, row } of folders) {
    if (source === 'unknown' || !items.get(id)) continue
    for (const [index, child] of children.entries()) {
      const entry = member(child, id, source)
      if (entry && !combined.has(entry)) parents.set(entry, { folder: row, index })
    }
  }
  // Reject the whole chain when an archive loops. Limit traversal to
  // the depth accepted by the sidebar importer, even on a long cycle.
  for (const [entry, { folder, index }] of parents) {
    let ancestor: ImportedRow | undefined = folder
    for (let i = 0; ancestor && i < 64; i++) ancestor = parents.get(ancestor)?.folder
    if (!ancestor) entry.parent = { key: folder.folder, index }
  }
  return count
}

// A split's outer title and URL are a preview of its active pane. Only
// its real panes can own document references.
export function* archiveDocuments(source: Source) {
  for (const row of source.rows) {
    if ('folder' in row) continue
    for (const page of row.split?.panes ?? [row]) if (page.document) yield page
  }
}

export function archiveIcons(row: ImportedRow) {
  if ('folder' in row) return 0
  return row.split ? row.split.panes.filter((pane) => pane.favicon).length : Number(!!row.favicon)
}

// Original IDs can connect folder children, split panes and approved icons during
// the read. The plan retains no item IDs, sessions or executable fields.
export function readArchivedTabs(
  body: string,
  now = Date.now(),
  findIcon?: TabIconReader,
  guided = false,
): ArchivePlan {
  const root = dict(JSON.parse(body.trim()))
  const rows = list(root.items)
  if (!rows.length || rows.length > 120_000)
    throw Error('Choose an Arc archive with up to 120,000 entries.')
  const groups = new Map<string, Source>()
  function groupFor(key: string, info: Omit<Source, 'rows'>) {
    const known = groups.get(key)
    if (known) return known
    if (groups.size >= 500) throw Error('This file has more than 500 sources.')
    const group: Source = { ...info, rows: [] }
    groups.set(key, group)
    return group
  }
  // A normal archive of independent tabs needs no cross-reference table.
  const link = rows.some((raw) => {
    const data = dict(dict(unwrap(dict(raw).sidebarItem)).data)
    return !!(data.splitView || data.list)
  })
  const links = new Map<string, LinkedItem | null>()
  const splits: Split[] = []
  const folders: FolderLink[] = []
  let skipped = 0
  for (const raw of rows) {
    const entry = dict(raw)
    const item = dict(unwrap(entry.sidebarItem))
    const data = dict(item.data)
    const id = link ? sourceID(item.id) : ''
    const linked: LinkedItem | undefined = id ? { source: '' } : undefined
    if (linked) links.set(id, links.has(id) ? null : linked)
    const seconds = entry.archivedAt
    // Foundation Date values are seconds since 1 January 2001 UTC.
    const when =
      typeof seconds === 'number' && seconds >= 0 ? Math.round((978307200 + seconds) * 1000) : NaN
    const reason = typeof entry.reason === 'string' ? entry.reason : Object.keys(dict(entry.reason))[0]
    const cleared = reason === 'clearButton' || reason === 'clearTabGroup'
    if (
      !Number.isFinite(when) ||
      when > now + 86_400_000 ||
      (reason !== 'auto' && reason !== 'manual' && !cleared)
    ) {
      skipped++
      continue
    }
    const { key, ...info } = destination(entry)
    if (linked) {
      linked.source = key
      const parent = item.parentID ?? item.parentId
      if (parent != null) linked.parent = sourceID(parent)
    }
    const tab = dict(unwrap(data.tab))
    const split = dict(unwrap(data.splitView))
    const meta = {
      when,
      name: label(item.title) || undefined,
      icon: label(iconFor(item)) || label(iconFor(sidebarDetail(data))) || undefined,
      ...((item.isUnread ?? tab.isUnread) === true && { unread: true }),
      auto: reason === 'auto',
      ...(cleared && { cleared: true }),
    }
    if (Object.hasOwn(data, 'sharedObject') || Object.hasOwn(data, 'welcomeToArc')) {
      // Only a guided switch can introduce local pages. A mixed
      // sidebar enum is never a fallback web tab.
      if (
        !guided ||
        Object.keys(data).length !== 1 ||
        windowSidebar(item) ||
        windowSidebar(entry) ||
        windowContext(entry.source)
      ) {
        skipped++
        continue
      }
      const collection = data.sharedObject
        ? arcCollection(data.sharedObject, meta.name ?? '', () => skipped++)
        : undefined
      const url = collection && collectionLink(collection)
      const local =
        collection && url ? { url, title: collection.name } : switchWelcomePage(data.welcomeToArc)
      if (!local) {
        skipped++
        continue
      }
      const page: ArchivedPage = {
        ...meta,
        ...local,
        name: switchPageName(local, meta.name),
        muted: false,
      }
      if (linked) linked.row = page
      groupFor(key, info).rows.push(page)
      continue
    }
    if (
      guided &&
      (data.arcDocument || data.easel) &&
      (data.tab || data.list || data.splitView || (data.arcDocument && data.easel))
    ) {
      skipped++
      continue
    }
    if (data.list && !data.tab && !data.splitView) {
      const ids = item.childrenIds ?? item.childrenIDs
      if (!linked || info.little || !Array.isArray(ids) || ids.length > 120_000) {
        skipped++
        continue
      }
      const saved = dict(unwrap(data.list))
      const row: ArchivedList = {
        ...meta,
        folder: String(folders.length),
        name: meta.name || label(saved.title) || 'Untitled',
        open: (item.isCollapsed ?? saved.isCollapsed) !== true,
      }
      const group = groupFor(key, info)
      linked.row = row
      folders.push({ id, source: key, children: ids.map(sourceID), row })
      group.rows.push(row)
      continue
    }
    if (data.splitView && !data.tab) {
      // Only a valid group consumes children. A missing, unsupported or
      // deleted pane leaves all remaining web tabs independently usable.
      const ids = list(item.childrenIds ?? item.childrenIDs)
      if (id && ids.length >= 2 && ids.length <= MAX_PANES) {
        const children = ids.map(sourceID)
        if (children.every(Boolean)) splits.push({ id, source: key, children, row: meta, layout: split })
      }
      skipped++
      continue
    }
    const saved = savedTab(tab)
    const address = string(saved.url).trim()
    const url =
      address.length <= 32_768 &&
      !/[\p{Cc}\p{Bidi_Control}]/u.test(address) &&
      (webURL(address) ?? sourceURL(address))
    const target = url
      ? { url: url.href, title: label(saved.title) }
      : !guided
        ? undefined
        : data.arcDocument || data.easel
          ? switchDocument(data, meta.name ?? '')
          : switchLocalPage(address)
    if (!target) {
      skipped++
      continue
    }
    const group = groupFor(key, info)
    const favicon = url && findIcon?.(tab, string(unwrap(entry.id)), string(unwrap(item.id)))
    const page: ArchivedPage = {
      ...meta,
      ...target,
      name: switchPageName(target, meta.name, address),
      ...(favicon ? { favicon } : {}),
      muted: saved.muted,
    }
    if (linked) linked.row = page
    group.rows.push(page)
  }
  if (!groups.size)
    throw Error(
      guided ? 'No supported Archive items in this file.' : 'No archived web tabs in this file.',
    )
  if (splits.length || folders.length) skipped -= joinChildren(groups, links, splits, folders)
  for (const group of groups.values()) group.rows.sort((a, b) => b.when - a.when)
  return { sources: [...groups.values()], skipped }
}

export function archiveSourceSummary(source: Source) {
  const first = source.rows[0]
  const splits = source.rows.filter((row) => row.split).length
  const folders = source.rows.filter((row) => 'folder' in row).length
  return {
    name: source.name,
    original: source.original,
    example: 'folder' in first ? first.name : first.name || first.title || new URL(first.url).hostname,
    ...(folders ? { folders } : {}),
    count: source.rows.length,
    auto: source.rows.filter((row) => row.auto).length,
    ...(splits ? { splits } : {}),
    oldest: source.rows.at(-1)!.when,
    newest: first.when,
  }
}

type Candidate = { page: ImportedRow; space: Space; little?: boolean; original?: string }
const identity = (spaceId: ID, profileId: ID, when: number, pages: { url: string }[]) =>
  JSON.stringify([spaceId, profileId, when, ...pages.map((p) => p.url)])

export function mergeArchive(
  data: Workspace,
  plan: ArchivePlan,
  targets: (ID | null)[],
  limit = archiveLimit(data),
  includeIcons = false,
  bindPage?: (page: Page, space: Space, original?: string) => void,
) {
  if (!Array.isArray(targets) || targets.length !== plan.sources.length)
    throw Error('Choose a Space or skip each group.')
  const selected: Candidate[] = []
  for (const [i, id] of targets.entries()) {
    if (id === null) continue
    const space = data.spaces.find((space) => space.id === id)
    if (!space) throw Error('A selected Space is no longer available.')
    const { little, rows, original } = plan.sources[i]
    for (const page of rows) selected.push({ page, space, little, original })
  }
  if (!selected.length) throw Error('Choose at least one Space.')
  selected.sort((a, b) => b.page.when - a.page.when)
  // Separate pins may have the same address and closure time. For
  // explicit children and lists, match existing copies one-for-one.
  // Unlinked duplicate rows still collapse as in the older reader.
  const seen = new Set<string>()
  const existing = new Map<string, number>()
  const remember = (key: string) => existing.set(key, (existing.get(key) ?? 0) + 1)
  function matches(key: string) {
    const count = existing.get(key)
    if (!count) return false
    existing.set(key, count - 1)
    return true
  }
  for (const { from, profileId, when, tab } of data.archive) {
    const key = identity(from.spaceId, profileId, when, tab.pages)
    if (from.folderId) remember(key)
    else seen.add(key)
  }
  const folders: ArchiveFolder[] = []
  const folderKey = (spaceId: ID, profile: ID, when: number, name: string) =>
    JSON.stringify(['list', spaceId, profile, when, name])
  for (const old of data.archiveFolders ?? [])
    remember(folderKey(old.from.spaceId, old.profileId, old.when, old.name))
  const accepted = new Map<string, ID>()
  const used = archiveSize(data)
  const rows: ArchiveEntry[] = []
  let duplicate = 0,
    overflow = 0
  for (const { page, space, little, original } of selected) {
    const base = { when: page.when, profileId: space.profileId }
    const from: Position = { spaceId: space.id, zone: page.parent ? 'pinned' : 'today' }
    if (page.parent) {
      from.folderId = page.parent.key
      from.index = page.parent.index
    }
    const reason = page.auto ? 'auto' : page.cleared ? 'cleared' : 'closed'
    if ('folder' in page) {
      const key = folderKey(space.id, space.profileId, page.when, page.name)
      if (matches(key)) {
        duplicate++
        continue
      }
      if (used + rows.length + folders.length >= limit) {
        overflow++
        continue
      }
      from.zone = 'pinned'
      const id = uid()
      accepted.set(page.folder, id)
      folders.push({
        ...base,
        from,
        reason,
        id,
        name: page.name,
        icon: page.icon,
        open: page.open,
      })
      continue
    }
    const panes = page.split?.panes ?? [page]
    const key = identity(space.id, space.profileId, page.when, panes)
    if (page.parent ? matches(key) : seen.has(key)) {
      duplicate++
      continue
    }
    if (!page.parent) seen.add(key)
    if (used + rows.length + folders.length >= limit) {
      overflow++
      continue
    }
    const contents = panes.map((pane) => {
      const content = pageFor(pane.url, pane.title, includeIcons ? pane.favicon : undefined)
      if (pane.muted) content.muted = true
      if (page.split && (pane.name || pane.icon)) content.pane = paneLabel(pane)
      bindPage?.(content, space, original)
      return content
    })
    const tab = tabFor(contents[0], page.when)
    if (page.split) {
      tab.pages = contents
      tab.activePage = contents[page.split.focused].id
      tab.axis = page.split.vertical ? 'vertical' : 'horizontal'
      tab.weights = [...page.split.weights]
    }
    if (page.name) tab.name = page.name
    if (page.icon) tab.icon = page.icon
    if (page.unread) tab.unread = true
    rows.push({
      id: uid(),
      ...base,
      from,
      tab,
      reason: !page.auto && little ? 'little' : reason,
    })
  }
  // A full destination or a prior import may have excluded the parent.
  // Never attach incoming items to an existing folder on a name match.
  if (plan.sources.some((source) => source.rows.some((row) => 'folder' in row))) {
    for (const entry of [...folders, ...rows]) {
      const { from } = entry
      if (!from.folderId) continue
      const parent = accepted.get(from.folderId)
      if (parent) from.folderId = parent
      else {
        delete from.index
        delete from.folderId
        if ('tab' in entry) from.zone = 'today'
      }
    }
  }
  // Keep all pre-existing rows and their relative order, including ties.
  const archive: ArchiveEntry[] = []
  let i = 0
  for (const old of data.archive) {
    while (i < rows.length && rows[i].when > old.when) archive.push(rows[i++])
    archive.push(old)
  }
  while (i < rows.length) archive.push(rows[i++])
  const archiveFolders = folders.length
    ? [...(data.archiveFolders ?? []), ...folders].sort((a, b) => b.when - a.when)
    : data.archiveFolders
  return {
    archive,
    archiveFolders,
    added: rows.length + folders.length,
    ...(folders.length && { folders: folders.length }),
    duplicate,
    overflow,
  }
}
