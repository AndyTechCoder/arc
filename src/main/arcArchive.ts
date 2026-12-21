import { dict, list, string, unwrap, iconFor } from '../shared/arcFormat'
import { originalSpace } from '../shared/arcRoutes'
import { webURL } from '../shared/urls'
import type { ArchiveEntry, ID, Space, Workspace } from '../shared/types'
import { MAX_ARCHIVE, pageFor, tabFor, uid } from '../shared/workspace'

interface ArchivedPage {
  url: string
  title: string
  name?: string
  icon?: string
  favicon?: string
  when: number
  auto: boolean
  muted: boolean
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
  const id = string(unwrap(dict(space).id ?? space))
  const original = originalSpace(id)
  if (original) return { key: original, original, name: 'Space ' + original.slice(0, 8) }
  if (/^[\w-]{1,64}$/.test(id)) return { key: 'other:' + id, name: id }
  if (raw === 'littleArc' || Object.hasOwn(source, 'littleArc'))
    return { key: 'littleArc', name: 'Little Arc', little: true }
  if (raw === 'standaloneSidebar' || Object.hasOwn(source, 'standaloneSidebar'))
    return { key: 'standaloneSidebar', name: 'Blank Window' }
  return { key: 'unknown', name: 'Other tabs' }
}

// Original item IDs can look up an approved local icon during a folder
// switch. Never retain IDs, embedded images, sessions or executable fields.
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
  let skipped = 0
  for (const raw of rows) {
    const entry = dict(raw)
    const item = dict(unwrap(entry.sidebarItem))
    const tab = dict(unwrap(dict(item.data).tab))
    const address = string(tab.savedURL ?? tab.url).trim()
    const url = address.length <= 32_768 && !/[\p{Cc}\p{Bidi_Control}]/u.test(address) && webURL(address)
    const seconds = entry.archivedAt
    // Foundation Date values are seconds since 1 January 2001 UTC.
    const when =
      typeof seconds === 'number' && seconds >= 0 ? Math.round((978307200 + seconds) * 1000) : NaN
    const reason = typeof entry.reason === 'string' ? entry.reason : Object.keys(dict(entry.reason))[0]
    if (
      !url ||
      !Number.isFinite(when) ||
      when > now + 86_400_000 ||
      (reason !== 'auto' && reason !== 'manual')
    ) {
      skipped++
      continue
    }
    const { key, ...info } = location(entry.source)
    let group = groups.get(key)
    if (!group) {
      if (groups.size >= 500) throw Error('This file has more than 500 sources.')
      groups.set(key, (group = { ...info, rows: [] }))
    }
    const mute = tab.savedMuteStatus
    const favicon = findIcon?.(string(unwrap(entry.id)), string(unwrap(item.id)))
    group.rows.push({
      when,
      ...(favicon ? { favicon } : {}),
      url: url.href,
      title: label(tab.savedTitle ?? tab.title),
      name: label(item.title) || undefined,
      icon: label(iconFor(item)) || label(iconFor(tab)) || undefined,
      auto: reason === 'auto',
      muted: mute === true || mute === 'muted' || Object.hasOwn(dict(mute), 'muted'),
    })
  }
  if (!groups.size) throw Error('No archived web tabs in this file.')
  for (const group of groups.values()) group.rows.sort((a, b) => b.when - a.when)
  return { sources: [...groups.values()], skipped }
}

export function archiveSourceSummary(source: Source) {
  const first = source.rows[0]
  return {
    name: source.name,
    original: source.original,
    example: first.name || first.title || new URL(first.url).hostname,
    count: source.rows.length,
    auto: source.rows.filter((row) => row.auto).length,
    oldest: source.rows.at(-1)!.when,
    newest: first.when,
  }
}

type Candidate = { page: ArchivedPage; space: Space; little?: boolean }
const identity = (spaceId: ID, when: number, url: string) => JSON.stringify([spaceId, when, url])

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
    data.archive.flatMap((entry) =>
      entry.tab.pages.length === 1
        ? [identity(entry.from.spaceId, entry.when, entry.tab.pages[0].url)]
        : [],
    ),
  )
  const rows: ArchiveEntry[] = []
  let duplicate = 0,
    overflow = 0
  for (const { page, space, little } of selected) {
    const key = identity(space.id, page.when, page.url)
    if (seen.has(key)) {
      duplicate++
      continue
    }
    seen.add(key)
    if (data.archive.length + rows.length >= limit) {
      overflow++
      continue
    }
    const content = pageFor(page.url, page.title, includeIcons ? page.favicon : undefined)
    if (page.muted) content.muted = true
    const tab = tabFor(content, page.when)
    if (page.name) tab.name = page.name
    if (page.icon) tab.icon = page.icon
    rows.push({
      id: uid(),
      when: page.when,
      profileId: space.profileId,
      from: { spaceId: space.id, zone: 'today' },
      tab,
      reason: page.auto ? 'auto' : little ? 'little' : 'closed',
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
