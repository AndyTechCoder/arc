import { dict, list, string, unwrap, iconFor, splitLayout, type Dict } from '../shared/arcFormat'
import { originalSpace } from '../shared/arcRoutes'
import { webURL } from '../shared/urls'
import type { ArchiveEntry, ID, Space, Workspace } from '../shared/types'
import { MAX_ARCHIVE, MAX_PANES, pageFor, tabFor, uid } from '../shared/workspace'

interface ArchivedPage {
  url: string
  title: string
  name?: string
  icon?: string
  favicon?: string
  when: number
  auto: boolean
  cleared?: boolean
  muted: boolean
  split?: ReturnType<typeof splitLayout> & { panes: ArchivedPage[] }
}
interface Source {
  name: string
  original?: string
  little?: boolean
  rows: ArchivedPage[]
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
  page?: ArchivedPage
}
type Split = {
  id: string
  children: string[]
  source: string
  row: Partial<ArchivedPage> & Pick<ArchivedPage, 'when' | 'auto'>
  layout: Dict
}

// Match only complete, unambiguous trees within a single source. The
// order of archive records and their timestamps do not imply a split.
function collectSplits(
  groups: Map<string, Source>,
  items: Map<string, LinkedItem | null>,
  splits: Split[],
) {
  const claimed = new Set<string>()
  const repeated = new Set<string>()
  for (const split of splits)
    for (const id of split.children) {
      if (claimed.has(id)) repeated.add(id)
      claimed.add(id)
    }
  const combined = new Set<ArchivedPage>()
  let count = 0
  for (const { id, children, source, row, layout } of splits) {
    const group = groups.get(source)
    if (!group || !items.get(id) || source === 'unknown' || group.little) continue
    const panes: ArchivedPage[] = []
    for (const child of children) {
      const entry = items.get(child)
      if (
        !entry?.page ||
        entry.source !== source ||
        repeated.has(child) ||
        (entry.parent !== undefined && entry.parent !== id)
      )
        break
      panes.push(entry.page)
    }
    if (panes.length !== children.length) continue
    const split = splitLayout(layout, children)
    for (const page of panes) combined.add(page)
    const active = panes[split.focused]
    group.rows.push({
      ...row,
      url: active.url,
      title: active.title,
      muted: active.muted,
      split: { ...split, panes },
    })
    count++
  }
  if (count)
    for (const group of groups.values()) group.rows = group.rows.filter((page) => !combined.has(page))
  return count
}

export function archiveIcons(row: ArchivedPage) {
  return row.split ? row.split.panes.filter((pane) => pane.favicon).length : Number(!!row.favicon)
}

// Original IDs can connect split panes and look up approved icons during
// the read. The plan retains no item IDs, sessions or executable fields.
export function readArchivedTabs(
  body: string,
  now = Date.now(),
  findIcon?: (...ids: string[]) => string | undefined,
): ArchivePlan {
  const root = dict(JSON.parse(body.trim()))
  const rows = list(root.items)
  if (!rows.length || rows.length > 120_000)
    throw Error('Choose an Arc archive with up to 120,000 entries.')
  const groups = new Map<string, Source>()
  // A normal archive of independent tabs needs no cross-reference table.
  const link = rows.some((raw) => !!dict(dict(unwrap(dict(raw).sidebarItem)).data).splitView)
  const links = new Map<string, LinkedItem | null>()
  const splits: Split[] = []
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
    const tab = dict(unwrap(data.tab))
    const split = dict(unwrap(data.splitView))
    const meta = {
      when,
      name: label(item.title) || undefined,
      icon: label(iconFor(item)) || label(iconFor(data.tab ? tab : split)) || undefined,
      auto: reason === 'auto',
      ...(cleared && { cleared: true }),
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
    const address = string(tab.savedURL ?? tab.url).trim()
    const url = address.length <= 32_768 && !/[\p{Cc}\p{Bidi_Control}]/u.test(address) && webURL(address)
    if (!url) {
      skipped++
      continue
    }
    let group = groups.get(key)
    if (!group) {
      if (groups.size >= 500) throw Error('This file has more than 500 sources.')
      groups.set(key, (group = { ...info, rows: [] }))
    }
    const mute = tab.savedMuteStatus
    const favicon = findIcon?.(string(unwrap(entry.id)), string(unwrap(item.id)))
    const page: ArchivedPage = {
      ...meta,
      ...(favicon ? { favicon } : {}),
      url: url.href,
      title: label(tab.savedTitle ?? tab.title),
      muted: mute === true || mute === 'muted' || Object.hasOwn(dict(mute), 'muted'),
    }
    if (linked) {
      linked.source = key
      linked.page = page
      const parent = item.parentID ?? item.parentId
      if (parent != null) linked.parent = sourceID(parent)
    }
    group.rows.push(page)
  }
  if (!groups.size) throw Error('No archived web tabs in this file.')
  if (splits.length) skipped -= collectSplits(groups, links, splits)
  for (const group of groups.values()) group.rows.sort((a, b) => b.when - a.when)
  return { sources: [...groups.values()], skipped }
}

export function archiveSourceSummary(source: Source) {
  const first = source.rows[0]
  const splits = source.rows.filter((row) => row.split).length
  return {
    name: source.name,
    original: source.original,
    example: first.name || first.title || new URL(first.url).hostname,
    count: source.rows.length,
    auto: source.rows.filter((row) => row.auto).length,
    ...(splits ? { splits } : {}),
    oldest: source.rows.at(-1)!.when,
    newest: first.when,
  }
}

type Candidate = { page: ArchivedPage; space: Space; little?: boolean }
const identity = (spaceId: ID, profileId: ID, when: number, pages: { url: string }[]) =>
  JSON.stringify([spaceId, profileId, when, ...pages.map((p) => p.url)])

export function mergeArchive(
  data: Workspace,
  plan: ArchivePlan,
  targets: (ID | null)[],
  limit = MAX_ARCHIVE,
  includeIcons = false,
) {
  if (!Array.isArray(targets) || targets.length !== plan.sources.length)
    throw Error('Choose a Space or skip each group.')
  const selected: Candidate[] = []
  for (const [i, id] of targets.entries()) {
    if (id === null) continue
    const space = data.spaces.find((space) => space.id === id)
    if (!space) throw Error('A selected Space is no longer available.')
    const { little, rows } = plan.sources[i]
    for (const page of rows) selected.push({ page, space, little })
  }
  if (!selected.length) throw Error('Choose at least one Space.')
  selected.sort((a, b) => b.page.when - a.page.when)
  const seen = new Set(
    data.archive.map((entry) =>
      identity(entry.from.spaceId, entry.profileId, entry.when, entry.tab.pages),
    ),
  )
  const rows: ArchiveEntry[] = []
  let duplicate = 0,
    overflow = 0
  for (const { page, space, little } of selected) {
    const panes = page.split?.panes ?? [page]
    const key = identity(space.id, space.profileId, page.when, panes)
    if (seen.has(key)) {
      duplicate++
      continue
    }
    seen.add(key)
    if (data.archive.length + rows.length >= limit) {
      overflow++
      continue
    }
    const contents = panes.map((pane) => {
      const content = pageFor(pane.url, pane.title, includeIcons ? pane.favicon : undefined)
      if (pane.muted) content.muted = true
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
    rows.push({
      id: uid(),
      when: page.when,
      profileId: space.profileId,
      from: { spaceId: space.id, zone: 'today' },
      tab,
      reason: page.auto ? 'auto' : little ? 'little' : page.cleared ? 'cleared' : 'closed',
    })
  }
  // Keep all pre-existing rows and their relative order, including ties.
  const archive: ArchiveEntry[] = []
  let i = 0
  for (const old of data.archive) {
    while (i < rows.length && rows[i].when > old.when) archive.push(rows[i++])
    archive.push(old)
  }
  while (i < rows.length) archive.push(rows[i++])
  return { archive, added: rows.length, duplicate, overflow }
}
