import type { DatabaseSync, StatementSync } from 'node:sqlite'
import { bookmarkAncestors, distinctBookmarks, indexBookmarks } from '../shared/bookmarkTree'
import { bookmarkOrder } from './bookmarkOrder'
import type { ImportItem } from '../shared/transfer'
import { webURL } from '../shared/urls'
import {
  bookmarkDepth,
  bookmarkKey,
  bookmarkLimit,
  bookmarkPNG,
  bookmarkIconBudget,
  bookmarkRoots,
  bookmarkTitle,
  bookmarkWords,
  matchesBookmark,
  type BookmarkPosition,
  type BookmarkEdit,
  type BookmarkEvent,
  type BookmarkNode,
  type BookmarkSnapshot,
  type BookmarkDates,
} from '../shared/bookmarks'

type Row = {
  id: number
  parent: number | null
  slot: number | null
  title: string
  url: string | null
  added: number | null
  modified: number | null
  used: number | null
}
type Listener = (changes: BookmarkEvent[], revision: number) => void
const special = (id: string) => id === '0' || bookmarkRoots.some((item) => item.id === id)
const readOnly = () => Error("Can't modify the root bookmark folders.")
const missing = () => Error("Can't find bookmark for id.")
const full = () => Error('The bookmark collection is full.')
const tooDeep = () => Error('Too many nested bookmark folders.')

function label(value: unknown) {
  if (typeof value !== 'string' || value.length > 4096) throw Error('Invalid bookmark title.')
  return bookmarkTitle(value)
}
function address(value: unknown) {
  const u = typeof value === 'string' && value.length <= 32768 && webURL(value)
  if (!u || u.href.length > 32768)
    throw Error('Use an HTTP or HTTPS bookmark without embedded credentials.')
  return u.href
}
function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Invalid bookmark arguments.')
  return value as Record<string, unknown>
}
function node(row: Row): BookmarkNode {
  const item: BookmarkNode = { id: String(row.id), title: row.title, syncing: false }
  if (row.parent !== null) {
    item.parentId = String(row.parent)
    item.index = row.slot!
    if (!row.parent) item.folderType = bookmarkRoots[row.id - 1].folderType
  }
  if (row.url !== null) item.url = row.url
  if (row.added) item.dateAdded = row.added
  if (row.modified) item.dateGroupModified = row.modified
  if (row.used) item.dateLastUsed = row.used
  return item
}
function checkIndex(index: unknown, size: number) {
  if (index === undefined) return size
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0 || index > size)
    throw Error('Index out of bounds.')
  return index
}

// Only the main process can see this database. The UI and extension
// bridge receive structured copies. Profile identity comes from the
// caller's registered window or partition and never from a bookmark ID.
export class BookmarkStore {
  private models = new Map<string, BookmarkModel>()
  private statements = new Map<string, StatementSync>()
  constructor(private db: DatabaseSync) {
    db.exec(
      'CREATE TABLE IF NOT EXISTS bookmarkState(profile TEXT PRIMARY KEY,sequence INTEGER NOT NULL,revision INTEGER NOT NULL);' +
        'CREATE TABLE IF NOT EXISTS bookmarks(profile TEXT NOT NULL,id INTEGER NOT NULL,parent INTEGER,slot INTEGER,title TEXT NOT NULL,url TEXT,added INTEGER,modified INTEGER,used INTEGER,PRIMARY KEY(profile,id)) WITHOUT ROWID;' +
        'CREATE INDEX IF NOT EXISTS bookmarkOrder ON bookmarks(profile,parent,slot);' +
        'CREATE INDEX IF NOT EXISTS bookmarkRecent ON bookmarks(profile, used DESC,added DESC,id DESC) WHERE url IS NOT NULL;' +
        'CREATE INDEX IF NOT EXISTS bookmarkAddress ON bookmarks(profile,url) WHERE url IS NOT NULL;' +
        'CREATE TABLE IF NOT EXISTS bookmarkImages(profile TEXT NOT NULL,url TEXT NOT NULL,image TEXT NOT NULL,PRIMARY KEY(profile,url)) WITHOUT ROWID;',
    )
  }
  forProfile(profile: string) {
    let model = this.models.get(profile)
    if (!model) {
      model = new BookmarkModel(this.db, profile, this.statements)
      this.models.set(profile, model)
    }
    return model
  }
  clear(profile: string) {
    this.models.get(profile)?.close()
    this.models.delete(profile)
    this.db.prepare('DELETE FROM bookmarks WHERE profile=?').run(profile)
    this.db.prepare('DELETE FROM bookmarkState WHERE profile=?').run(profile)
    this.db.prepare('DELETE FROM bookmarkImages WHERE profile=?').run(profile)
  }
}

export class BookmarkModel {
  private listeners = new Set<Listener>()
  private closed = false
  private sql(text: string) {
    if (this.closed) throw Error('This Profile is no longer available.')
    let stmt = this.statements.get(text)
    if (!stmt) this.statements.set(text, (stmt = this.db.prepare(text)))
    return stmt
  }
  constructor(
    private db: DatabaseSync,
    private profile: string,
    private statements: Map<string, StatementSync>,
  ) {
    if (!this.sql('SELECT 1 FROM bookmarkState WHERE profile=?').get(profile)) {
      this.transaction(() => {
        this.sql('INSERT INTO bookmarkState VALUES (?,3,0)').run(profile)
        this.insert('0', null, null, '')
        for (const [index, root] of bookmarkRoots.entries()) this.insert(root.id, '0', index, root.title)
      })
    }
  }
  private transaction<T>(commit: () => T) {
    this.db.exec('SAVEPOINT bookmarkEdit')
    try {
      const answer = commit()
      this.db.exec('RELEASE bookmarkEdit')
      return answer
    } catch (error) {
      this.db.exec('ROLLBACK TO bookmarkEdit; RELEASE bookmarkEdit')
      throw error
    }
  }
  close() {
    this.closed = true
    this.listeners.clear()
  }
  watch(callback: Listener) {
    this.listeners.add(callback)
    return () => {
      this.listeners.delete(callback)
    }
  }
  hasURL(url: string) {
    return !!this.sql('SELECT 1 FROM bookmarks WHERE profile=? AND url=? LIMIT 1').get(this.profile, url)
  }
  // The switch receipt needs only site names. Keep paths, bookmark
  // titles, folders and favicons out of its reply, even for large trees.
  signInOrigins() {
    const sites = new Set<string>()
    for (const { url } of this.sql(
      'SELECT url FROM bookmarks WHERE profile=? AND url IS NOT NULL',
    ).iterate(this.profile)) {
      if (typeof url !== 'string') continue
      const page = webURL(url)
      if (page?.protocol === 'https:') sites.add(page.origin)
    }
    return [...sites].sort()
  }

  get revision() {
    return this.sql('SELECT revision FROM bookmarkState WHERE profile=?').get(this.profile)!
      .revision as number
  }
  private insert(
    id: string,
    parent: string | null,
    index: number | null,
    title: string,
    url?: string,
    dates?: BookmarkDates,
  ) {
    this.sql('INSERT INTO bookmarks VALUES(?,?,?,?,?,?,?,?,?)').run(
      this.profile,
      Number(id),
      parent === null ? null : Number(parent),
      index,
      title,
      url ?? null,
      dates?.dateAdded ?? null,
      dates?.dateGroupModified ?? null,
      dates?.dateLastUsed ?? null,
    )
  }
  private find(id: unknown) {
    if (!bookmarkKey(id)) throw Error('Invalid bookmark id.')
    const row = this.sql('SELECT * FROM bookmarks WHERE profile=? AND id=?').get(
      this.profile,
      Number(id),
    )
    if (!row) throw missing()
    return node(row as Row)
  }
  private children(id: string) {
    return (
      this.sql('SELECT * FROM bookmarks WHERE profile=? AND parent=? ORDER BY slot').all(
        this.profile,
        Number(id),
      ) as Row[]
    ).map(node)
  }
  private list() {
    return (
      this.sql('SELECT * FROM bookmarks WHERE profile=? ORDER BY parent,slot').all(this.profile) as Row[]
    ).map(node)
  }
  private tree(id: unknown) {
    if (!bookmarkKey(id)) throw Error('Invalid bookmark id.')
    const nodes = this.list()
    const byId = new Map<string, BookmarkNode>()
    for (const n of nodes) {
      byId.set(n.id, n)
      if (!n.url) n.children = []
    }
    const root = byId.get(id)
    if (!root) throw missing()
    for (const n of nodes) if (n.parentId) byId.get(n.parentId)?.children?.push(n)
    return root
  }
  // Keep the images in a separate table so tree reads, especially by
  // extensions, never serialize a bitmap. There is no network fallback.
  images(urls?: string[]) {
    const images = new Map<string, string>()
    if (urls) {
      const lookup = this.sql('SELECT image FROM bookmarkImages WHERE profile=? AND url=?')
      for (const url of new Set(urls)) {
        const image = lookup.get(this.profile, url)?.image
        if (typeof image === 'string') images.set(url, image)
      }
    } else {
      const rows = this.sql('SELECT url,image FROM bookmarkImages WHERE profile=?').iterate(this.profile)
      for (const row of rows) images.set(row.url as string, row.image as string)
    }
    return images
  }
  private putImages(icons: Map<string, string>) {
    if (!icons.size) return
    let size = Number(
      this.sql('SELECT sum(length(image)) AS n FROM bookmarkImages WHERE profile=?').get(this.profile)
        ?.n ?? 0,
    )
    const insert = this.sql('INSERT OR IGNORE INTO bookmarkImages VALUES (?,?,?)')
    for (const [url, icon] of icons) {
      if (icon.length + size > bookmarkIconBudget || !bookmarkPNG(icon)) continue
      if (insert.run(this.profile, url, icon).changes) size += icon.length
    }
  }
  snapshot(): BookmarkSnapshot {
    return { root: this.tree('0'), revision: this.revision }
  }
  read(method: string, value?: unknown): BookmarkNode[] {
    switch (method) {
      case 'getTree':
        return [this.tree('0')]
      case 'getSubTree':
        return [this.tree(value)]
      case 'getChildren':
        return this.children(this.find(value).id)
      case 'get': {
        const ids = Array.isArray(value) ? value : [value]
        if (!ids.length || ids.length > bookmarkLimit + 4) throw Error('Invalid list of bookmark IDs.')
        if (ids.length > 24) {
          const byId = new Map(this.list().map((item) => [item.id, item]))
          return ids.map((id) => {
            const item = byId.get(id)
            if (!item) throw missing()
            return item
          })
        }
        return ids.map((id) => this.find(id))
      }
      case 'getRecent': {
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1)
          throw Error('numberOfItems cannot be less than 1.')
        return (
          this.sql(
            'SELECT * FROM bookmarks WHERE profile=? AND url IS NOT NULL ORDER BY added DESC,id DESC LIMIT ?',
          ).all(this.profile, Math.min(value, bookmarkLimit)) as Row[]
        ).map(node)
      }
      case 'search': {
        const criteria: Record<string, unknown> =
          typeof value === 'string' ? { query: value } : asRecord(value)
        const { title, url, query } = criteria
        if (
          ![title, url, query].every(
            (v) => v === undefined || (typeof v === 'string' && v.length <= 32768),
          )
        )
          throw Error('Invalid bookmark search.')
        const words = bookmarkWords(String(query ?? ''))
        if (words.length > 128) throw Error('Too many search terms.')
        const exact = url === undefined ? undefined : webURL(String(url))?.href
        if (url !== undefined && !exact) return []
        const results: BookmarkNode[] = []
        const visit = (item: BookmarkNode) => {
          if (
            !special(item.id) &&
            (exact === undefined || item.url === exact) &&
            (title === undefined || item.title === title) &&
            matchesBookmark(item, words)
          ) {
            const { children: _, ...flat } = item
            results.push(flat)
          }
          item.children?.forEach(visit)
        }
        visit(this.tree('0'))
        return results
      }
      default:
        throw Error('Unknown bookmark request.')
    }
  }

  private size(parent?: string) {
    return parent === undefined
      ? Number(this.sql('SELECT count(*) AS n FROM bookmarks WHERE profile=?').get(this.profile)!.n) - 4
      : Number(
          this.sql('SELECT count(*) AS n FROM bookmarks WHERE profile=? AND parent=?').get(
            this.profile,
            Number(parent),
          )!.n,
        )
  }
  private shift(parent: string, from: number, offset: number) {
    this.sql('UPDATE bookmarks SET slot=slot+? WHERE profile=? AND parent=? AND slot>=?').run(
      offset,
      this.profile,
      Number(parent),
      from,
    )
  }
  private touch(id: string, now: number) {
    this.sql('UPDATE bookmarks SET modified=? WHERE profile=? AND id=?').run(
      now,
      this.profile,
      Number(id),
    )
  }
  private destination(id: unknown, item?: BookmarkNode) {
    let parent = this.find(id)
    if (parent.id === '0') throw readOnly()
    if (parent.url) throw Error('The destination must be a folder.')
    let depth = 0
    while (parent.parentId) {
      if (parent.id === item?.id) throw Error("Can't move a folder to itself or its descendants.")
      if (++depth > bookmarkDepth) throw tooDeep()
      parent = this.find(parent.parentId)
    }
    if (item && !item.url) {
      const deepest = this.sql(
        'WITH RECURSIVE tree(id,depth) AS (SELECT ?,0 UNION ALL SELECT b.id,t.depth+1 FROM bookmarks b JOIN tree t ON b.parent=t.id WHERE b.profile=?) SELECT max(depth) AS height FROM tree',
      ).get(Number(item.id), this.profile)
      if (Number(deepest!.height) + depth > bookmarkDepth) throw tooDeep()
    }
    return id as string
  }
  private change(edit: BookmarkEdit, events: BookmarkEvent[], now: number) {
    if (edit.kind === 'create') {
      const details = asRecord(edit.entry)
      const title = details.title === undefined ? '' : label(details.title)
      const url = details.url === undefined || details.url === '' ? undefined : address(details.url)
      const parent = this.destination(details.parentId === undefined ? '2' : details.parentId)
      const size = this.size(parent)
      const index = checkIndex(details.index, size)
      if (this.size() >= bookmarkLimit) throw full()
      const key = this.sql(
        'UPDATE bookmarkState SET sequence=sequence+1 WHERE profile=? RETURNING sequence',
      ).get(this.profile)!
      const id = String(key.sequence)
      if (index < size) this.shift(parent, index, 1)
      this.insert(id, parent, index, title, url, {
        dateAdded: now,
        dateGroupModified: url ? undefined : now,
      })
      this.touch(parent, now)
      const result = this.find(id)
      events.push({ type: 'onCreated', args: [id, result] })
      return result
    }
    const current = this.find(edit.id)
    const { id, parentId, index } = current
    if (!parentId || index === undefined || special(id)) throw readOnly()
    switch (edit.kind) {
      case 'update': {
        const changes = asRecord(edit.changes)
        const title = changes.title === undefined ? current.title : label(changes.title)
        const url = changes.url === undefined || changes.url === '' ? current.url : address(changes.url)
        if (current.url === undefined && url) throw Error("Can't set the URL of a bookmark folder.")
        if (title === current.title && url === current.url) return current
        this.sql('UPDATE bookmarks SET title=?,url=? WHERE profile=? AND id=?').run(
          title,
          url ?? null,
          this.profile,
          Number(id),
        )
        events.push({ type: 'onChanged', args: [id, url ? { title, url } : { title }] })
        return this.find(id)
      }
      case 'move': {
        const into = asRecord(edit.destination)
        const parent = this.destination(into.parentId === undefined ? parentId : into.parentId, current)
        const size = this.size(parent)
        let at = checkIndex(into.index, size)
        // Chromium specifies the insertion gap before removing the source.
        if (parentId === parent && at > index) at--
        if (parentId === parent && at === index) return current
        this.shift(parentId, index + 1, -1)
        if (at < size) this.shift(parent, at, 1)
        this.sql('UPDATE bookmarks SET parent=?,slot=? WHERE profile=? AND id=?').run(
          Number(parent),
          at,
          this.profile,
          Number(id),
        )
        this.touch(parentId, now)
        if (parent !== parentId) this.touch(parent, now)
        events.push({
          type: 'onMoved',
          args: [id, { index: at, parentId: parent, oldIndex: index, oldParentId: parentId }],
        })
        return this.find(id)
      }
      case 'remove':
      case 'removeTree': {
        const removed = current.url ? current : this.tree(id)
        if (edit.kind === 'remove' && removed.children?.length) throw Error('Folder is not empty.')
        this.sql(
          'WITH RECURSIVE tree(id) AS (SELECT ? UNION ALL SELECT b.id FROM bookmarks b JOIN tree t ON b.parent=t.id WHERE b.profile=?) DELETE FROM bookmarks WHERE profile=? AND id IN tree',
        ).run(Number(id), this.profile, this.profile)
        this.shift(parentId, index + 1, -1)
        this.touch(parentId, now)
        delete removed.index
        delete removed.parentId
        events.push({ type: 'onRemoved', args: [id, { index, parentId, node: removed }] })
        return undefined
      }
      default:
        throw Error('Unknown bookmark action.')
    }
  }

  private apply<T>(fn: (events: BookmarkEvent[]) => T, expected?: number) {
    const events: BookmarkEvent[] = []
    const result = this.transaction(() => {
      if (expected !== undefined && expected !== this.revision)
        throw Error('Bookmarks changed. Review the current selection and try again.')
      const answer = fn(events)
      if (
        events.some(
          (event) =>
            event.type === 'onChanged' || event.type === 'onRemoved' || event.type === 'onImportBegan',
        )
      )
        this.sql(
          'DELETE FROM bookmarkImages WHERE profile=? AND NOT EXISTS (SELECT 1 FROM bookmarks b WHERE b.profile=bookmarkImages.profile AND b.url=bookmarkImages.url)',
        ).run(this.profile)
      if (events.length)
        this.sql('UPDATE bookmarkState SET revision=revision+1 WHERE profile=?').run(this.profile)
      return answer
    })
    if (events.length) {
      const revision = this.revision
      for (const listener of this.listeners) listener(events, revision)
    }
    return result
  }
  edit(change: BookmarkEdit, expected?: number) {
    return this.apply((events) => this.change(change, events, Date.now()), expected)
  }
  batch(edits: BookmarkEdit[], expected: number) {
    if (!Array.isArray(edits) || edits.length < 1 || edits.length > 1000)
      throw Error('Select between 1 and 1,000 bookmarks.')
    return this.apply((events) => {
      const now = Date.now()
      return edits.map((edit) => this.change(edit, events, now))
    }, expected)
  }
  arrange(
    ids: string[],
    destination: BookmarkPosition | null,
    expected: number,
    prior?: BookmarkSnapshot,
  ) {
    this.apply((events) => {
      const root = prior?.revision === expected ? prior.root : this.tree('0')
      const plan = bookmarkOrder(root, ids, destination)
      const now = Date.now()
      const remove = this.sql('DELETE FROM bookmarks WHERE profile=? AND id=?')
      const place = this.sql('UPDATE bookmarks SET parent=?,slot=? WHERE profile=? AND id=?')
      for (const id of plan.removed) remove.run(this.profile, Number(id))
      for (const { id, index, parentId } of plan.slots)
        place.run(Number(parentId), index, this.profile, Number(id))
      for (const parent of plan.parents) this.touch(parent, now)
      events.push(...plan.events)
    }, expected)
  }
  // Duplicate from a fixed tree to keep a paste into a descendant finite.
  // Validate provenance here. The renderer only supplies local IDs.
  copy(ids: string[], destination: BookmarkPosition, expected: number) {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > bookmarkLimit)
      throw Error('Choose bookmarks to copy.')
    return this.apply((events) => {
      const parent = this.destination(destination.parentId)
      const tree = indexBookmarks(this.tree('0'))
      const rows = distinctBookmarks(
        tree,
        [...new Set(ids)].map((id) => {
          const item = tree.get(id)
          if (!item) throw missing()
          if (special(id)) throw readOnly()
          return item
        }),
      )
      const now = Date.now()
      const size = tree.get(parent)!.children!.length
      const gap = checkIndex(destination.index, size)
      if (gap < size) this.shift(parent, gap, rows.length)
      const depth = bookmarkAncestors(tree, parent).length + 1
      let count = tree.size - 4
      let seq = Number(
        this.sql('SELECT sequence FROM bookmarkState WHERE profile=?').get(this.profile)!.sequence,
      )
      const add = (row: BookmarkNode, parentId: string, index: number, level: number) => {
        if (++count > bookmarkLimit) throw full()
        if (level > bookmarkDepth) throw tooDeep()
        const id = String(++seq)
        const dates = { dateAdded: now, ...(!row.url && { dateGroupModified: now }) }
        this.insert(id, parentId, index, row.title, row.url, dates)
        const copy: BookmarkNode = {
          id,
          title: row.title,
          index,
          parentId,
          syncing: false,
          ...dates,
          ...(row.url && { url: row.url }),
        }
        if (events.length <= 256) events.push({ type: 'onCreated', args: [id, copy] })
        row.children?.forEach((child, i) => add(child, id, i, level + 1))
        return id
      }
      const result = rows.map((row, i) => add(row, parent, gap + i, depth))
      this.touch(parent, now)
      this.sql('UPDATE bookmarkState SET sequence=? WHERE profile=?').run(seq, this.profile)
      if (events.length > 256)
        events.splice(
          0,
          events.length,
          { type: 'onImportBegan', args: [] },
          { type: 'onImportEnded', args: [] },
        )
      return result
    }, expected)
  }
  sort(id: string, expected: number) {
    return this.apply((events) => {
      this.destination(id)
      const rows = this.children(id)
      const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
      rows.sort((a, b) => Number(!!a.url) - Number(!!b.url) || compare.compare(a.title, b.title))
      let changed = false
      for (const [index, row] of rows.entries()) {
        if (row.index === index) continue
        changed = true
        this.sql('UPDATE bookmarks SET slot=? WHERE profile=? AND id=?').run(
          index,
          this.profile,
          Number(row.id),
        )
      }
      if (changed) {
        this.touch(id, Date.now())
        events.push({ type: 'onChildrenReordered', args: [id, { childIds: rows.map((row) => row.id) }] })
      }
    }, expected)
  }
  // Undo receives a main-process snapshot of this Profile. Never restore
  // a renderer-supplied tree or reuse its sequence for new identifiers.
  restore(before: BookmarkSnapshot, expected: number, icons?: Map<string, string>) {
    if (before.revision + 1 !== expected) throw Error('This change can no longer be undone.')
    return this.apply((events) => {
      const prior = this.list()
      const current = new Map(prior.map((row) => [row.id, row]))
      const replacement = new Set<string>()
      this.sql('DELETE FROM bookmarks WHERE profile=?').run(this.profile)
      const visit = (item: BookmarkNode) => {
        if (replacement.has(item.id) || !bookmarkKey(item.id)) throw Error('Invalid bookmark.')
        replacement.add(item.id)
        const previous = current.get(item.id)
        const used = previous?.url === item.url ? previous?.dateLastUsed : undefined
        this.insert(item.id, item.parentId ?? null, item.index ?? null, item.title, item.url, {
          ...item,
          dateLastUsed: used ?? item.dateLastUsed,
        })
        if (!special(item.id)) {
          const { children: _, ...flat } = item
          if (!previous) events.push({ type: 'onCreated', args: [item.id, flat] })
          else {
            if (previous.title !== item.title || previous.url !== item.url)
              events.push({
                type: 'onChanged',
                args: [item.id, { title: item.title, ...(item.url && { url: item.url }) }],
              })
            if (previous.parentId !== item.parentId || previous.index !== item.index)
              events.push({
                type: 'onMoved',
                args: [
                  item.id,
                  {
                    oldIndex: previous.index!,
                    oldParentId: previous.parentId!,
                    index: item.index!,
                    parentId: item.parentId!,
                  },
                ],
              })
          }
        }
        item.children?.forEach(visit)
      }
      visit(before.root)
      if (icons) {
        this.sql('DELETE FROM bookmarkImages WHERE profile=?').run(this.profile)
        this.putImages(icons)
      }
      for (const item of prior) {
        if (!replacement.has(item.id) && item.parentId && replacement.has(item.parentId)) {
          const { parentId, index, ...removed } = item
          events.push({ type: 'onRemoved', args: [item.id, { parentId, index: index!, node: removed }] })
        }
      }
      if (!events.length || events.length > 256)
        events.splice(
          0,
          events.length,
          { type: 'onImportBegan', args: [] },
          { type: 'onImportEnded', args: [] },
        )
    }, expected)
  }
  used(id: string, url: string) {
    const current = this.find(id)
    if (current.url !== url || !url) throw missing()
    this.sql('UPDATE bookmarks SET used=? WHERE profile=? AND id=?').run(
      Date.now(),
      this.profile,
      Number(id),
    )
  }

  // Switch inputs have already passed the inert bookmark reader. Allocate
  // new IDs in one transaction. Never use a source GUID, parent ID, meta_info
  // payload or source ordering number as a local database key.
  import(
    items: ImportItem[],
    {
      expectedLinks,
      revision,
      expectedItems,
      icons,
      onFolder,
    }: {
      expectedLinks?: number
      revision?: number
      expectedItems?: number
      icons?: ReadonlyMap<string, string>
      onFolder?: (source: string, id: string) => void
    } = {},
  ) {
    return this.apply((events) => {
      const images = new Map<string, string>()
      const now = Date.now()
      let sequence = Number(
        this.sql('SELECT sequence FROM bookmarkState WHERE profile=?').get(this.profile)!.sequence,
      )
      const initial = this.size()
      let count = initial
      let links = 0
      const next = new Map<string, number>()
      const create = (item: ImportItem, parent: string, depth: number) => {
        if (depth > bookmarkDepth) throw tooDeep()
        const root =
          depth === 1 &&
          item.type === 'group' &&
          bookmarkRoots.find((r) => r.folderType === item.bookmark?.root)
        if (root) {
          const { dateAdded, dateGroupModified } = item.bookmark ?? {}
          this.sql(
            'UPDATE bookmarks SET added=COALESCE(added,?),modified=MAX(IFNULL(modified,0),?) WHERE profile=? AND id=?',
          ).run(dateAdded ?? null, dateGroupModified ?? 0, this.profile, Number(root.id))
          if (item.bookmark?.sourceFolder) onFolder?.(item.bookmark.sourceFolder, root.id)
          if (item.type === 'group') for (const child of item.children) create(child, root.id, 1)
          return
        }
        if (++count > bookmarkLimit) throw full()
        if (item.type === 'tab' && item.pages.length !== 1) throw Error('Invalid bookmark.')
        const id = String(++sequence)
        const title = label(
          item.bookmark?.title ?? (item.type === 'tab' ? item.pages[0].title : item.name),
        )
        const url = item.type === 'tab' ? address(item.pages[0].url) : undefined
        if (url) {
          const image = icons?.get(url) ?? item.bookmark?.icon
          if (image) images.set(url, image)
        }
        const slot = next.get(parent) ?? this.size(parent)
        next.set(parent, slot + 1)
        this.insert(id, parent, slot, title, url, {
          dateAdded: item.bookmark?.dateAdded ?? now,
          dateGroupModified: url ? undefined : item.bookmark?.dateGroupModified,
          dateLastUsed: url ? item.bookmark?.dateLastUsed : undefined,
        })
        // A small import supplies all created nodes in tree order. Large
        // changes use a single invalidation bracket to avoid flooding workers.
        if (events.length <= 256) events.push({ type: 'onCreated', args: [id, this.find(id)] })
        if (item.type === 'group') {
          if (item.bookmark?.sourceFolder) onFolder?.(item.bookmark.sourceFolder, id)
          next.set(id, 0)
          for (const child of item.children) create(child, id, depth + 1)
        } else links++
      }
      for (const item of items) create(item, '2', 1)
      if (
        (expectedItems !== undefined && count - initial !== expectedItems) ||
        (expectedLinks !== undefined && expectedLinks !== links)
      )
        throw Error('Some bookmarks were missing.')
      this.sql('UPDATE bookmarkState SET sequence=? WHERE profile=?').run(sequence, this.profile)
      if (next.size) {
        if (events.length > 256) events.length = 0
        events.unshift({ type: 'onImportBegan', args: [] })
        events.push({ type: 'onImportEnded', args: [] })
      }
      this.putImages(images)
      return links
    }, revision)
  }
}
