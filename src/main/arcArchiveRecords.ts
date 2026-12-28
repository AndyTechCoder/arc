import { dict, list, sidebarItemId, unwrap, type Dict } from '../shared/arcFormat'
import { originalSpace } from '../shared/arcRoutes'
import { windowSidebar } from '../shared/arcContainers'

// ArchiveDataStoreClient.ArchivedItemSource is a single case. A private
// or contradictory tag cannot be presented as an ordinary "Other tabs".
type Source = { key: string; name: string; original?: string; little?: boolean }
const other = { key: 'unknown', name: 'Other tabs' }
const little = { key: 'littleArc', name: 'Little Arc', little: true }
const blank = { key: 'standaloneSidebar', name: 'Blank Window' }

function spaceLocation(value: unknown): Source | undefined {
  const raw = unwrap(value)
  if (value !== raw && Object.keys(dict(value)).length !== 1) return
  const space = dict(raw)
  if (Object.keys(space).length > 1) return
  const id = sidebarItemId(space.id ?? space.spaceID ?? raw)
  const original = originalSpace(id)
  if (original) return { key: original, original, name: 'Space ' + original.slice(0, 8) }
  return /^[\w-]{1,64}$/.test(id) ? { key: 'other:' + id, name: id } : undefined
}

function destination(entry: Dict): Source | undefined {
  const source = entry.source
  if (source == null) {
    const legacy = entry.spaceID_legacy ?? entry.spaceID
    return legacy == null ? other : spaceLocation(legacy)
  }
  const fields = dict(source)
  const keys = Object.keys(fields)
  const name = typeof source === 'string' ? source : keys.length === 1 ? keys[0] : ''
  if (name === 'space') return spaceLocation(fields.space)
  const tag = fields[name]
  if (tag != null && tag !== true && (tag !== dict(tag) || Object.keys(tag).length)) return
  if (name === 'littleArc') return little
  if (name === 'standaloneSidebar') return blank
  if (name === 'unknown') return other
  return undefined
}

export function sourceID(value: unknown) {
  const id = sidebarItemId(value)
  return /^[\w-]{1,128}$/.test(id) ? id : ''
}

function excluded(value: unknown) {
  const row = dict(value)
  return (
    (row.isPrivate != null && row.isPrivate !== false) ||
    (row.isIncognito != null && row.isIncognito !== false) ||
    windowSidebar(row)
  )
}

function marked(entry: Dict, item: Dict) {
  const data = dict(item.data)
  if (excluded(entry) || excluded(entry.sidebarItem) || excluded(item) || excluded(data)) return true
  for (const payload of Object.values(data)) {
    if (excluded(payload) || excluded(unwrap(payload))) return true
  }
  return false
}

type RecordRow = { entry: Dict; item: Dict; source: Source }

// A folder and its panes can precede each other in either order. Build the
// graph only if a record has to be protected. Both directions of the saved
// relationship count here, even if a damaged tree could not be restored.
function omitDescendants(rows: RecordRow[], roots: Set<string>, hidden: Set<string>) {
  const links = new Map<string, string[]>()
  function link(parent: string, child: string) {
    if (!parent || !child) return
    const list = links.get(parent)
    if (list) list.push(child)
    else links.set(parent, [child])
  }
  for (const { item } of rows) {
    const id = sourceID(item.id)
    const parent = sourceID(item.parentID ?? item.parentId)
    if (roots.has(parent) && id) hidden.add(id)
    link(parent, id)
    for (const child of list(item.childrenIds ?? item.childrenIDs)) link(id, sourceID(child))
  }
  // Set iteration includes newly discovered children and stops at cycles.
  for (const id of hidden) for (const child of links.get(id) ?? []) hidden.add(child)
  return rows.filter((row) => {
    const { item, entry } = row
    const parent = sourceID(item.parentID ?? item.parentId)
    const id = sourceID(item.id)
    if (roots.has(parent) || hidden.has(parent) || hidden.has(id)) return false
    // Separate public and private entries can share a stale identifier.
    // Keep an independent public page without resolving that reference.
    if (roots.has(id)) row.item = { ...item, id: undefined }
    const icon = sourceID(entry.id)
    if (roots.has(icon) || hidden.has(icon)) row.entry = { ...entry, id: undefined }
    return true
  })
}

const limit = 120_000
const invalid = 'Choose an Arc archive with up to 120,000 entries.'

// Arc's ordered dictionary can be saved as records, keyed records or
// alternating keys and payloads. Validate IDs before loading cached icons.
export function archiveRecords(root: Dict, excludedSpaces?: ReadonlySet<string>) {
  if (excluded(root)) throw Error(invalid)
  const rows: RecordRow[] = []
  const roots = new Set<string>()
  const hidden = new Set<string>()
  let count = 0
  let link = false
  function add(raw: unknown, key?: string) {
    if (++count > limit) throw Error(invalid)
    const entry = dict(raw)
    const item = dict(unwrap(entry.sidebarItem))
    const id = Object.hasOwn(item, 'id') ? sourceID(item.id) : key
    const source = destination(entry)
    if (!source || (source.original && excludedSpaces?.has(source.original)) || marked(entry, item)) {
      if (id) roots.add(id)
      if (key) roots.add(key)
      for (const child of list(item.childrenIds ?? item.childrenIDs)) {
        const name = sourceID(child)
        if (name) hidden.add(name)
      }
      return
    }
    if (key !== undefined && (!key || key !== id)) return
    const data = dict(item.data)
    link ||= !!(data.splitView || data.list)
    rows.push({ entry, item: id && item.id !== id ? { ...item, id } : item, source })
  }
  const raw = root.items
  if (Array.isArray(raw)) {
    if (raw.length > limit * 2) throw Error(invalid)
    for (let i = 0; i < raw.length; i++) {
      const row = raw[i]
      const record = dict(row)
      // A damaged paired key must not turn its payload into a
      // freestanding record. Count the rejected pair as one item.
      const key =
        typeof row === 'string' ||
        (!Object.hasOwn(record, 'sidebarItem') &&
          (Object.hasOwn(record, 'rawValue') || Object.hasOwn(record, '_0')))
      if (key && Object.hasOwn(dict(raw[i + 1]), 'sidebarItem')) add(raw[++i], sourceID(row))
      else add(row)
    }
  } else {
    const items = dict(raw)
    for (const key of Object.keys(items)) add(items[key], sourceID(key))
  }
  if (!count) throw Error(invalid)
  const result = hidden.size || roots.size ? omitDescendants(rows, roots, hidden) : rows
  return { rows: result, link, skipped: count - result.length }
}
