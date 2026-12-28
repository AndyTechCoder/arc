import { type FolderTarget, prepareFolder } from './folderSearch'
import type { ID, Page, Space, Tab, Workspace } from './types'
import { internationalHost, searchText } from './searchTerms'
import { pageCaption } from './tabTitles'
import { activePage, profileFor } from './workspace'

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

interface SpaceIndex {
  rows: Row[]
  folders: FolderTarget[]
  favorites: number
  offsets: Map<ID, number>
  preparedRows: number
  preparedFolders: number
  pending: { ids: ID[]; at: number; parent?: FolderTarget; favorites?: boolean }[]
}

function start(data: Workspace, space: Space): SpaceIndex {
  return {
    rows: [],
    folders: [],
    favorites: 0,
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
      rows.push(...rowsFor(item))
    }
  }
}

// Only the order and offsets are shared across immutable snapshots.
// A partially built index reads the remaining tab objects from its own
// snapshot, even if a query meanwhile finished work on the other one.
export function shareTabSearch(before: Workspace, after: Workspace, tabs: ReadonlyMap<ID, Tab>) {
  const prior = indexes.get(before)
  if (!prior) return
  const next = new Map<ID, SpaceIndex>()
  for (const [id, index] of prior) {
    let rows = index.rows
    for (const [key, tab] of tabs) {
      const offset = index.offsets.get(key)
      if (offset === undefined || offset >= rows.length) continue
      if (rows === index.rows) rows = rows.slice()
      for (const [i, row] of rowsFor(tab).entries()) {
        const old = index.rows[offset + i]
        if (row.page === old.page && row.name === old.name) row.fields ??= old.fields
        rows[offset + i] = row
      }
    }
    if (index.pending.length)
      next.set(id, {
        ...index,
        rows: rows === index.rows ? rows.slice() : rows,
        folders: index.folders.slice(),
        pending: index.pending.map((cursor) => ({ ...cursor })),
      })
    else next.set(id, rows === index.rows ? index : { ...index, rows })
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
  }
}
