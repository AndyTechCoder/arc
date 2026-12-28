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
  const { label, title, display, url } = pageCaption(row.page)
  const fields: Fields = {
    label: searchText(label),
    title: label === title ? undefined : searchText(title),
    display: searchText(display),
    alias: internationalHost(url) || undefined,
    url: searchText(url),
    letters: 0,
  }
  fields.letters =
    letterMask(fields.label) |
    letterMask(fields.title ?? '') |
    letterMask(fields.display) |
    letterMask(fields.alias ?? '') |
    letterMask(fields.url) |
    (row.name && row.name !== fields.label ? letterMask(row.name) : 0)
  return (row.fields = fields)
}

// Build the flat list in Sidebar order. The same iterator can be finished
// synchronously by the first real query if it arrives during idle work.
class SpaceIndex {
  readonly rows: Row[] = []
  readonly folders: FolderTarget[] = []
  favorites = 0
  readonly build: Generator<void>
  constructor(data: Workspace, space: Space) {
    const target = this
    let count = 0
    function* add(ids: ID[], parent?: FolderTarget): Generator<void> {
      for (const id of ids) {
        const item = data.items[id]
        if (item?.kind === 'folder' && parent) {
          const folder = { id, name: item.name, path: parent.path + ' / ' + item.name, parent }
          target.folders.push(folder)
          yield* add(item.children, folder)
        } else if (item?.kind === 'tab') target.rows.push(...rowsFor(item))
        if (++count % 64 === 0) yield
      }
    }
    function* fill() {
      yield* add(profileFor(data, space).favorites)
      target.favorites = target.rows.length
      yield* add(space.pinned, { id: space.id, name: space.name, path: space.name })
      yield* add(space.today)
    }
    this.build = fill()
  }
}
function indexFor(data: Workspace, space: Space) {
  // Mutable callers (e.g. import previews) must observe in-place edits.
  if (!Object.isFrozen(data)) return new SpaceIndex(data, space)
  let spaces = indexes.get(data)
  if (!spaces) indexes.set(data, (spaces = new Map()))
  let index = spaces.get(space.id)
  if (!index) spaces.set(space.id, (index = new SpaceIndex(data, space)))
  return index
}

export function tabIndex(data: Workspace, space: Space) {
  const index = indexFor(data, space)
  while (!index.build.next().done) {
    /* Complete the remaining chunks. */
  }
  return index
}

export function* prepareTabSearch(data: Workspace, profileId: ID) {
  if (!Object.isFrozen(data)) return
  for (const space of data.spaces) {
    if (space.profileId !== profileId) continue
    const index = indexFor(data, space)
    while (!index.build.next().done) yield
    let count = 0
    for (const folder of index.folders) {
      prepareFolder(folder)
      if (++count % 64 === 0) yield
    }
    for (const row of index.rows) {
      searchFields(row)
      if (++count % 64 === 0) yield
    }
  }
}
