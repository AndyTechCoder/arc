import { type FolderTarget, prepareFolder } from './folderSearch'
import type { ID, Page, Space, Tab, Workspace } from './types'
import { internationalHost, searchText } from './searchTerms'
import { pageCaption, pageLabel } from './tabTitles'
import { activePage, profileFor, titleOf } from './workspace'

// Entries are owned by immutable sidebar objects. A navigation or rename
// creates a new object for the edited row. Closing a tab or clearing the
// workspace never leaves a permanent text or URL index behind.
interface Fields {
  label: string
  title?: string
  display: string
  alias?: string
  url: string
  letters: number
  nameLetters: number
  titleLetters: number
  addressLetters: number
}
interface Row {
  tab: Tab
  page: Page
  primary: boolean
  name?: string
  fields?: Fields
}
const cachedRows = new WeakMap<Tab, Row[]>()
const indexes = new WeakMap<Workspace, Map<ID, SpaceIndex>>()

function rowsFor(tab: Tab) {
  const cached = cachedRows.get(tab)
  if (cached) return cached
  const selected = tab.pages.length === 1 ? tab.pages[0] : activePage(tab)
  const name = tab.name && searchText(tab.name)
  const rows: Row[] = tab.pages.map((page) => ({
    tab,
    page,
    primary: page === selected,
    name,
    fields: undefined,
  }))
  if (Object.isFrozen(tab)) cachedRows.set(tab, rows)
  return rows
}

// A fuzzy match, even one split between title and URL, requires every
// ASCII letter and digit in the query. Ignore punctuation and whitespace
// here. Collisions only send more rows to the full scorer.
export function letterMask(text: string) {
  let bits = 0
  for (let i = 0; i < text.length; i++) {
    const n = text.charCodeAt(i)
    if (n >= 97 && n <= 122) bits |= 1 << (n - 97)
    else if (n >= 48 && n <= 57) bits |= 1 << (26 + (n % 6))
  }
  return bits
}

export function searchFields(row: Row) {
  if (row.fields) return row.fields
  const { label: caption, title, display, url } = pageCaption(row.page)
  const label = row.page.pane?.name || caption
  const fields: Fields = {
    label: searchText(label),
    title: label === title ? undefined : searchText(title),
    display: searchText(display),
    alias: internationalHost(url) || undefined,
    url: searchText(url),
    letters: 0,
    nameLetters: 0,
    titleLetters: 0,
    addressLetters: 0,
  }
  fields.addressLetters =
    letterMask(fields.display) | letterMask(fields.alias ?? '') | letterMask(fields.url)
  fields.titleLetters = letterMask(fields.label) | letterMask(fields.title ?? '')
  fields.nameLetters = row.name === fields.label ? fields.titleLetters : letterMask(row.name ?? '')
  fields.letters = fields.addressLetters | fields.titleLetters | fields.nameLetters
  return (row.fields = fields)
}

// A single ASCII letter or digit only has four possible text matches.
// Prepare one column per key in idle time for very large Spaces. Each
// byte selects a score (including the URL weight), plus a name flag for
// split labels. Longer and non-ASCII queries always use the full scorer.
const batch = 64
const byName = 16
const strength = [0, 54, 72, 91, 120]
const points = strength.concat(strength.map((value) => value * 0.76))
function column(n: number) {
  if (n >= 97 && n <= 122) return n - 97
  if (n >= 48 && n <= 57) return n - 48 + 26
  return -1
}

function recordKeys(keys: Uint8Array, row: number, text: string, field: 'title' | 'name' | 'url') {
  const offset = field === 'url' ? strength.length : 0
  for (let i = 0; i < text.length; i++) {
    const key = column(text.charCodeAt(i))
    if (key < 0) continue
    const at = batch * key + row
    const match = offset + (!i ? (text.length === 1 ? 4 : 3) : text.charCodeAt(i - 1) === 32 ? 2 : 1)
    if (points[match] >= points[keys[at] & (byName - 1)])
      keys[at] = field === 'name' ? match | byName : match
  }
}

function keyBatch(rows: Row[], start: number) {
  const keys = new Uint8Array(36 * batch)
  const count = Math.min(batch, rows.length - start)
  for (let i = 0; i < count; i++) {
    const row = rows[start + i]
    const { label, title, display, url } = searchFields(row)
    recordKeys(keys, i, label, 'title')
    if (title) recordKeys(keys, i, title, 'title')
    recordKeys(keys, i, display, 'title')
    recordKeys(keys, i, url, 'url')
    if (row.primary && row.name) recordKeys(keys, i, row.name, 'name')
  }
  return keys
}

// Return the first row that isn't ready yet. A query never waits for
// preparation to finish, including after a rename or a change of pane.
export function firstKey(
  index: SpaceIndex,
  query: string,
  typed: string | null,
  score: Float64Array,
  named: Uint8Array,
) {
  const key = column(query.charCodeAt(0))
  if (key < 0 || query.length !== 1) return 0
  let i = 0
  for (const keys of index.keys) {
    if (!keys) break
    const end = Math.min(i + batch, score.length)
    for (let j = key * batch; i < end; i++, j++) {
      const code = keys[j]
      const raw = points[code & (byName - 1)]
      const exact = typed === index.urls[i]
      const name = !exact && (code & byName) !== 0
      score[i] = exact ? 140 : raw + (name && raw >= 90 ? 9 : 0)
      named[i] = Number(name)
    }
  }
  return i
}

// Dense arrays parallel to rows let the Command Bar apply recent activity
// and suppress duplicate addresses without walking every tab's object graph.
interface SpaceIndex {
  rows: Row[]
  urls: string[]
  initial: number[]
  keys: (Uint8Array | undefined)[]
  folders: FolderTarget[]
  favorites: number
  pinnedEnd: number
  offsets: Map<ID, number>
  lookup?: Lookup
  preparedRows: number
  preparedFolders: number
  pending: { ids: ID[]; at: number; parent?: FolderTarget; favorites?: boolean }[]
}

function start(data: Workspace, space: Space): SpaceIndex {
  return {
    rows: [],
    urls: [],
    initial: [],
    keys: [],
    folders: [],
    favorites: 0,
    pinnedEnd: 0,
    offsets: new Map(),
    preparedRows: 0,
    preparedFolders: 0,
    pending: [
      { ids: space.today, at: 0 },
      { ids: space.pinned, at: 0, parent: { id: space.id, name: space.name, path: space.name } },
      { ids: profileFor(data, space).favorites, at: 0, favorites: true },
    ],
  }
}

// Keep only the lists and cursors, never a suspended traversal holding
// an old workspace. A real query can finish the remaining idle chunks.
function advance(data: Workspace, index: SpaceIndex) {
  const { pending, rows } = index
  for (let i = 0; i < 64 && pending.length; i++) {
    const list = pending[pending.length - 1]
    if (list.at === list.ids.length) {
      if (list.favorites) index.favorites = rows.length
      // The top-level pinned list finishes after all of its folders.
      if (list.parent && !list.parent.parent) index.pinnedEnd = rows.length
      pending.pop()
      continue
    }
    const id = list.ids[list.at++]
    const item = data.items[id]
    const parent = list.parent
    if (item?.kind === 'folder' && parent) {
      const folder = { id, name: item.name, path: parent.path + ' / ' + item.name, parent }
      index.folders.push(folder)
      pending.push({ ids: item.children, at: 0, parent: folder })
    } else if (item?.kind === 'tab') {
      index.offsets.set(id, rows.length)
      for (const row of rowsFor(item)) {
        rows.push(row)
        index.urls.push(row.page.url)
        index.initial.push(defaultScore(row))
      }
    }
  }
}

// The empty Command Bar offers one result per tab, even for a split.
function defaultScore(row: Row) {
  return row.primary ? (row.tab.sleeping ? 8 : 19) : 0
}

// Only the order and offsets are shared across immutable snapshots.
// A partially built index reads the remaining tab objects from its own
// snapshot, even if a query meanwhile finished work on the other one.
export function shareTabSearch(before: Workspace, after: Workspace, tabs: ReadonlyMap<ID, Tab>) {
  const prior = indexes.get(before)
  if (!prior) return
  const next = new Map<ID, SpaceIndex>()
  for (const [id, index] of prior) {
    // Each index owns its list of prepared batches. The buffers are
    // immutable and only edited batches need new text comparisons.
    const keys = index.keys.slice()
    let { rows, urls, initial, lookup } = index
    for (const [key, tab] of tabs) {
      const offset = index.offsets.get(key)
      if (offset === undefined || offset >= rows.length) continue
      if (rows === index.rows) rows = rows.slice()
      for (const [i, row] of rowsFor(tab).entries()) {
        const old = index.rows[offset + i]
        if (row.page === old.page && row.name === old.name) row.fields ??= old.fields
        const at = offset + i
        rows[at] = row
        const part = Math.floor(at / batch)
        if (
          keys[part] &&
          (old.page !== row.page || old.primary !== row.primary || old.name !== row.name)
        )
          keys[part] = undefined
        if (row.page.url !== urls[at]) {
          lookup = undefined
          if (urls === index.urls) urls = urls.slice()
          urls[at] = row.page.url
        } else if (
          lookup &&
          groupByTitle.has(pageCaption(row.page).host) &&
          (pageLabel(row.page) !== pageLabel(old.page) || titleOf(tab) !== titleOf(old.tab))
        ) {
          // A selection, sleep or favicon change can share the lookup. Only
          // changes to a grouped title or address affect history matching.
          lookup = undefined
        }
        const score = defaultScore(row)
        if (score !== initial[at]) {
          if (initial === index.initial) initial = initial.slice()
          initial[at] = score
        }
      }
    }
    if (index.pending.length)
      next.set(id, {
        ...index,
        keys,
        rows: rows === index.rows ? rows.slice() : rows,
        urls: urls === index.urls ? urls.slice() : urls,
        initial: initial === index.initial ? initial.slice() : initial,
        folders: index.folders.slice(),
        pending: index.pending.map((cursor) => ({ ...cursor })),
      })
    else next.set(id, rows === index.rows ? index : { ...index, rows, urls, initial, keys, lookup })
  }
  if (next.size) indexes.set(after, next)
}

function indexFor(data: Workspace, space: Space) {
  // Mutable callers (e.g. import previews) must observe in-place edits.
  if (!Object.isFrozen(data)) return start(data, space)
  let spaces = indexes.get(data)
  if (!spaces) indexes.set(data, (spaces = new Map()))
  let index = spaces.get(space.id)
  if (!index) spaces.set(space.id, (index = start(data, space)))
  return index
}

export function tabIndex(data: Workspace, space: Space) {
  const index = indexFor(data, space)
  while (index.pending.length) advance(data, index)
  return index
}

// Arc 1.177 groups repeat visits to the same named item on these hosts
// even when its path changes (e.g. a Figma document at different nodes).
export const groupByTitle = new Set([
  'figma.com',
  'maps.google.com',
  'notion.so',
  'app.notion.com',
  'zoom.us',
  'opentable.com',
  'zillow.com',
  'github.com',
  'app.mode.com',
  'console.cloud.google.com',
])

export function groupKey(host: string, title: string) {
  return title && groupByTitle.has(host) ? host + '\n' + title.trim().toLowerCase() : undefined
}

// Work on a whole snapshot, including every pane. A pending lookup must
// never hide a visit to a different address with the same title.
type Positions = Map<string, number | number[]>
interface Lookup {
  next: number
  positions?: Positions
  groups: Positions
}

// Most addresses and titles occur once. Store a list only when a second
// tab or split pane uses the same key, preserving sidebar order.
function record(map: Positions, key: string, at: number) {
  const before = map.get(key)
  if (before === undefined) map.set(key, at)
  else if (typeof before === 'number') map.set(key, [before, at])
  else before.push(at)
}

export function preparedTabs({ rows, lookup }: SpaceIndex) {
  return lookup?.next === rows.length ? lookup : undefined
}

function* prepareLookup(index: SpaceIndex) {
  const { rows } = index
  const built: Lookup = (index.lookup ??= {
    next: 0,
    positions: rows.length >= 512 ? new Map() : undefined,
    groups: new Map(),
  })
  while (built.next < rows.length) {
    const at = built.next++
    const { page, tab } = rows[at]
    if (built.positions) record(built.positions, page.url, at)
    const { host, label } = pageCaption(page)
    if (groupByTitle.has(host)) {
      // A split can match by its combined title or an individual pane.
      const key = groupKey(host, titleOf(tab))
      if (key) record(built.groups, key, at)
      const pane = tab.pages.length > 1 && groupKey(host, page.pane?.name || label)
      if (pane && pane !== key) record(built.groups, pane, at)
    }
    if (built.next % 128 === 0) yield
  }
}

export function* prepareTabSearch(data: Workspace, profileId: ID) {
  if (!Object.isFrozen(data)) return
  for (const space of data.spaces) {
    if (space.profileId !== profileId) continue
    const index = indexFor(data, space)
    while (index.pending.length) {
      advance(data, index)
      yield
    }
    let count = 0
    while (index.preparedFolders < index.folders.length) {
      prepareFolder(index.folders[index.preparedFolders++])
      if (++count % 64 === 0) yield
    }
    while (index.preparedRows < index.rows.length) {
      searchFields(index.rows[index.preparedRows++])
      if (++count % 64 === 0) yield
    }
    yield* prepareLookup(index)
    if (index.rows.length >= 2048) {
      for (let i = 0; i * batch < index.rows.length; i++) {
        if (index.keys[i]) continue
        index.keys[i] = keyBatch(index.rows, i * batch)
        yield
      }
    }
  }
}
