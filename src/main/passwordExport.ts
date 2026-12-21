import { randomUUID } from 'node:crypto'
import { loginOrigin, type ImportReview, type SavedEntry, type SavedLogin } from '../shared/savedData'

export const csvLimit = 12 * 1024 * 1024
export const invalidCsv =
  'Choose an unmodified password CSV exported from Arc or Chrome. It must include url, username and password.'
function invalid(): never {
  throw Error(invalidCsv)
}

// Arc/Chromium export UTF-8 CSV. Accept CRLF, LF, embedded line breaks,
// quoted fields and doubled quotes. A record with ambiguous columns must
// never associate a secret with the wrong site.
function* records(value: string) {
  let row: string[] = [],
    field = '',
    quoted = false,
    closed = false
  for (let i = 0; i < value.length; i++) {
    const ch = value[i]
    if (quoted) {
      if (ch !== '"') field += ch
      else if (value[i + 1] === '"') {
        i++
        field += '"'
      } else {
        quoted = false
        closed = true
      }
    } else if (ch === ',' || ch === '\n' || ch === '\r') {
      row.push(field)
      if (row.length > 32) invalid()
      field = ''
      closed = false
      if (ch !== ',') {
        if (ch === '\r' && value[i + 1] === '\n') i++
        if (row.length > 1 || row[0]) yield row
        row = []
      }
    } else if (closed) invalid()
    else if (ch === '"') {
      if (field.length) invalid()
      quoted = true
    } else field += ch
    if (field.length > 64 * 1024) invalid()
  }
  if (quoted) invalid()
  if (field || closed || row.length) yield [...row, field]
}

export function preparePasswords(bytes: Uint8Array, existing: SavedEntry[]) {
  if (bytes.length > csvLimit) invalid()
  const value = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (value.includes('\0')) invalid()
  const rows = records(value)
  const first = rows.next()
  if (first.done) invalid()
  const names = first.value.map((v) => v.trim().toLowerCase())
  if (names.length > 32 || new Set(names).size !== names.length) invalid()
  const url = names.indexOf('url'),
    user = names.indexOf('username'),
    pass = names.indexOf('password'),
    note = names.indexOf('note')
  if (url < 0 || user < 0 || pass < 0) invalid()

  const review: ImportReview = {
    id: randomUUID(),
    ready: 0,
    unsupported: 0,
    conflicts: 0,
    duplicates: 0,
  }
  const key = (e: SavedLogin) => JSON.stringify([e.site, e.username])
  const matches = (a: SavedLogin, b: SavedLogin) => a.password === b.password && a.note === b.note
  const saved = new Map(existing.flatMap((e) => (e.kind === 'passwords' ? [[key(e), e] as const] : [])))
  const groups = new Map<string, { item: SavedLogin; count: number; conflict: boolean }>()
  let total = 0
  for (const cells of rows) {
    if (++total > 50000 || cells.length !== names.length) invalid()
    const raw = cells[url],
      username = cells[user],
      password = cells[pass],
      memo = cells[note] ?? ''
    const site = /^https:\/\/[^/]/i.test(raw) ? loginOrigin(raw) : ''
    if (!site || !password || password.length > 2048 || memo.length > 2048 || username.length > 512) {
      review.unsupported++
      continue
    }
    const item: SavedLogin = {
      id: randomUUID(),
      kind: 'passwords',
      site,
      password,
      username,
      note: memo,
    }
    const identity = key(item)
    const prior = saved.get(identity)
    if (prior) {
      if (matches(item, prior)) review.duplicates++
      else review.conflicts++
      continue
    }
    const group = groups.get(identity)
    if (!group) groups.set(identity, { item, count: 1, conflict: false })
    else {
      group.count++
      if (!matches(group.item, item)) group.conflict = true
    }
  }
  const additions: SavedLogin[] = []
  for (const { item, count, conflict } of groups.values()) {
    if (conflict) review.conflicts += count
    else {
      review.duplicates += count - 1
      additions.push(item)
    }
  }
  review.ready = additions.length
  return { review, additions }
}
