import { createHash } from 'node:crypto'
import { dict, readLocalTheme } from '../../shared/arcFormat'
import { webURL } from '../../shared/urls'
import { groupColor } from '../../shared/groupColors'
import { MAX_PANES, paneLabel } from '../../shared/workspace'
import type { ID, Axis, PaneLabel, Theme, TodayGroup } from '../../shared/types'

// Only these properties cross devices. In particular a bookmark has no
// navigation stack, live URL of a pin, cookies, favicon bytes or Profile.
type Link = { url: string; title: string; pane?: PaneLabel }
type SpaceInfo = { kind: 'space'; name: string; automaticName?: true; icon: string; theme: Theme }
type FolderInfo = { kind: 'folder'; name: string; icon?: string }
export type TabInfo = {
  kind: 'tab'
  name?: string
  icon?: string
  links: Link[]
  axis: Axis
  weights: number[]
  group?: TodayGroup
}
export type Body = SpaceInfo | FolderInfo | TabInfo
export type Order = { parent: ID; zone: 'spaces' | 'pinned' | 'today' | 'children'; index: number }
export type Row = { body: Body; order: Order }
export type Sidebar = Record<ID, Row>

// Moving a folder and editing its name on separate devices commute. Each
// register carries a logical clock, with the device ID breaking simultaneous
// ties. Never order changes by wall time or a file provider's timestamps.
interface Change<T> {
  tick: number
  writer: string
  value: T
}
type Entry = { body: Change<Body | null>; order: Change<Order> }
export type Replica = Record<ID, Entry>
export type Baseline = Record<ID, [string, string]>
export const maxRows = 60_000
const hash = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('base64url')
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
export const validDevice = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)
export function checkedId(raw: unknown) {
  if (
    typeof raw !== 'string' ||
    !/^[A-Za-z0-9_-]{1,96}$/.test(raw) ||
    raw in Object.prototype ||
    raw === 'prototype'
  )
    throw Error('Invalid sidebar identifier.')
  return raw
}
function text(raw: unknown, max: number) {
  if (typeof raw !== 'string' || raw.length > max) throw Error('Invalid sidebar label.')
  return raw
}
export function link(raw: unknown): Link {
  const v = dict(raw)
  const url = text(v.url, 32_768)
  if (!webURL(url)) throw Error('Unsupported tab address.')
  const item = dict(v.pane)
  const pane = paneLabel({
    name: item.name === undefined ? undefined : text(item.name, 4096),
    icon: item.icon === undefined ? undefined : text(item.icon, 128),
  })
  return { url, title: text(v.title, 4096), ...(pane && { pane }) }
}
function content(input: unknown): Body {
  const v = dict(input)
  const icon = v.icon === undefined ? undefined : text(v.icon, 128)
  const name = v.name === undefined ? undefined : text(v.name, 4096)
  if (v.kind === 'space') {
    const theme = readLocalTheme(v.theme)
    if (!theme || name === undefined) throw Error('Invalid synced Space.')
    const space: SpaceInfo = { kind: 'space', name, icon: icon ?? '', theme }
    if (v.automaticName === true) space.automaticName = true
    return space
  }
  if (v.kind === 'folder' && name !== undefined) return { kind: 'folder', name, icon }
  if (
    v.kind !== 'tab' ||
    !Array.isArray(v.links) ||
    v.links.length < 1 ||
    v.links.length > MAX_PANES ||
    !Array.isArray(v.weights) ||
    v.weights.length !== v.links.length ||
    v.weights.some((n) => typeof n !== 'number' || !Number.isFinite(n) || n < 0) ||
    Math.abs(v.weights.reduce((a: number, b: number) => a + b, 0) - 1) > 0.00001 ||
    (v.axis !== 'horizontal' && v.axis !== 'vertical')
  )
    throw Error('Invalid synced tab.')
  const group = dict(v.group)
  return {
    kind: 'tab',
    name,
    icon,
    links: v.links.map(link),
    axis: v.axis,
    weights: v.weights,
    group:
      v.group === undefined
        ? undefined
        : {
            id: checkedId(group.id),
            title: text(group.title, 160),
            ...(groupColor(group.color) ? { color: group.color } : {}),
            ...(group.unnamed === true ? { unnamed: true as const } : {}),
          },
  }
}
function position(input: unknown): Order {
  const { zone, parent, index } = dict(input)
  if (
    (zone !== 'spaces' && zone !== 'pinned' && zone !== 'today' && zone !== 'children') ||
    typeof index !== 'number' ||
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index > maxRows
  )
    throw Error('Invalid sidebar position.')
  return { parent: zone === 'spaces' ? '' : checkedId(parent), zone, index }
}
function change<T>(input: unknown, decode: (v: unknown) => T): Change<T> {
  const { tick, writer, value } = dict(input)
  if (
    !validDevice(writer) ||
    typeof tick !== 'number' ||
    !Number.isSafeInteger(tick) ||
    tick < 1 ||
    tick > 2 ** 48
  )
    throw Error('Invalid change number.')
  return { tick, writer, value: decode(value) }
}
export function readReplica(input: unknown): Replica {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > maxRows)
    throw Error('Invalid sidebar sync data.')
  const replica: Replica = {}
  for (const [id, v] of Object.entries(input)) {
    const item = dict(v)
    replica[checkedId(id)] = {
      body: change(item.body, (b) => (b === null ? null : content(b))),
      order: change(item.order, position),
    }
  }
  return replica
}
export function readBaseline(input: unknown): Baseline {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > maxRows)
    throw Error('Invalid local sidebar state.')
  const out: Baseline = {}
  for (const [id, pair] of Object.entries(input)) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair.some((v) => typeof v !== 'string' || !/^[a-zA-Z0-9_-]{43}$/.test(v))
    )
      throw Error('Invalid local change record.')
    out[checkedId(id)] = [pair[0], pair[1]]
  }
  return out
}

// Re-parse local data through the exact same allowlist as network input.
export function row(body: Body, order: Order): Row {
  return { body: content(body), order: position(order) }
}
export function footprint(rows: Sidebar, restored?: (id: ID) => ID | undefined): Baseline {
  const out: Baseline = {}
  for (const [id, item] of Object.entries(rows)) {
    // An archive and restore can both happen between syncs and leave an
    // identical row. Only the local checkpoint needs the archive entry ID.
    const entry = item.order.zone === 'today' ? restored?.(id) : undefined
    out[checkedId(id)] = [hash(entry ? [item.body, entry] : item.body), hash(item.order)]
  }
  return out
}
function latest<T>(a: Change<T>, b: Change<T>): Change<T> {
  if (a.tick !== b.tick) return a.tick > b.tick ? a : b
  if (a.writer !== b.writer) return a.writer > b.writer ? a : b
  if (!same(a.value, b.value))
    throw Error('Two computers are using the same sync identity. Reconnect one of them.')
  return a
}
export function merge(a: Replica, b: Replica) {
  const next = { ...a }
  for (const [id, other] of Object.entries(b)) {
    const own = a[id]
    next[id] = own
      ? { body: latest(own.body, other.body), order: latest(own.order, other.order) }
      : other
  }
  if (Object.keys(next).length > maxRows) throw Error('There are too many sidebar items to sync.')
  return next
}
export function edited(
  prior: Replica,
  before: Baseline,
  now: Sidebar,
  writer: string,
  after = footprint(now),
  expired?: ReadonlySet<ID>,
) {
  if (!validDevice(writer)) throw Error('Invalid sync identity.')
  // Reserve the immediate successor of each content revision for its own
  // Auto-Archive timer. A concurrent edit from that same revision always
  // wins, regardless of unrelated edits on the computer running the timer.
  let tick = 1
  for (const entry of Object.values(prior))
    tick = Math.max(tick, entry.body.tick + 2, entry.order.tick + 2)
  const update = <T>(value: T): Change<T> => ({ tick, writer, value })
  const next = { ...prior }
  for (const [id, item] of Object.entries(now)) {
    const start = before[id]
    const priorRow = prior[id]
    const initial = !start || !priorRow
    // Pinning saves the current destination even if it happens to match
    // the last Today URL. Preserve that choice against a concurrent expiry.
    const pinned = priorRow?.order.value.zone === 'today' && item.order.zone !== 'today'
    next[id] = {
      body: initial || pinned || start[0] !== after[id][0] ? update(item.body) : priorRow.body,
      order: initial || start[1] !== after[id][1] ? update(item.order) : priorRow.order,
    }
  }
  // Retain the deletion itself, without retaining the URL. A stale device
  // returning later cannot bring a deleted tab back simply by reconnecting.
  for (const id of Object.keys(before)) {
    if (now[id] || !prior[id]?.body.value) continue
    const { body, order } = prior[id]
    const deletion = update(null)
    if (expired?.has(id) && order.value.zone === 'today') deletion.tick = body.tick + 1
    next[id] = { body: deletion, order }
  }
  return next
}
export function live(replica: Replica) {
  const rows: Sidebar = {}
  for (const [id, r] of Object.entries(replica)) {
    if (r.body.value) rows[id] = { body: r.body.value, order: r.order.value }
  }
  return rows
}
export function totals(items: Sidebar) {
  let spaces = 0,
    tabs = 0,
    folders = 0
  for (const { body } of Object.values(items)) {
    if (body.kind === 'space') spaces++
    else if (body.kind === 'folder') folders++
    else tabs++
  }
  return { spaces, tabs, folders }
}
