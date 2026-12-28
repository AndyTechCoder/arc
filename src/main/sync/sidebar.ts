import type { Patch } from 'immer'
import type { ID, SidebarItem, Space, Tab, Workspace } from '../../shared/types'
import { webURL } from '../../shared/urls'
import {
  newSpace,
  numberUnnamedSpaces,
  pageFor,
  paneLabel,
  tabsIn,
  uid,
  validateWorkspace,
} from '../../shared/workspace'
import { checkedId, row, same, type Order, type Sidebar, type TabInfo } from './records'

type Zone = Exclude<Order['zone'], 'spaces'>

// This conversion is deliberately one way. No Profile IDs, permissions,
// Boost code, navigation records, Favorites or documents enter a replica.
export function project(data: Workspace): Sidebar {
  const result: Sidebar = {}
  function list(ids: ID[], parent: ID, zone: Zone) {
    let index = 0
    for (const id of ids) {
      const item = data.items[id]
      if (item.kind === 'folder') {
        if (item.github || item.pendingGitHub) continue
        const children = list(item.children, id, 'children')
        if (!children && item.children.length) continue
        result[checkedId(id)] = row(
          { kind: 'folder', name: item.name.slice(0, 4096), icon: item.icon },
          { parent, zone, index: index++ },
        )
      } else {
        if (item.pull) continue
        const links = item.pages.map((page) => {
          const bookmark = zone === 'today' ? page : (page.home ?? page)
          const pane =
            page.pane && item.pages.length > 1
              ? paneLabel({
                  name: page.pane.name?.slice(0, 4096),
                  icon: page.pane.icon?.slice(0, 128),
                })
              : undefined
          return { url: bookmark.url, title: bookmark.title.slice(0, 4096), ...(pane && { pane }) }
        })
        if (links.some((page) => !webURL(page.url) || page.url.length > 32768)) continue
        const body: TabInfo = {
          kind: 'tab',
          name: item.name?.slice(0, 4096),
          icon: item.icon,
          links,
          axis: item.axis,
          weights: item.weights,
          group: zone === 'today' ? item.todayGroup : undefined,
        }
        result[checkedId(id)] = row(body, { parent, zone, index: index++ })
      }
    }
    return index
  }
  for (const [index, space] of data.spaces.entries()) {
    const { id, name, icon, theme } = space
    result[checkedId(id)] = row(
      { kind: 'space', name, automaticName: space.automaticName || undefined, icon, theme },
      { parent: '', zone: 'spaces', index },
    )
    list(space.pinned, id, 'pinned')
    list(space.today, id, 'today')
  }
  return result
}

// Two independent moves can put A in B and B in A. An insert can also
// arrive while someone else deletes its parent. Rescue the affected rows
// at the top level rather than hiding a subtree or losing a local edit.
function destination(rows: Sidebar, id: ID, first: ID) {
  const { order, body } = rows[id]
  const fallback: Order = {
    parent: first,
    zone: order.zone === 'today' && body.kind === 'tab' ? 'today' : 'pinned',
    index: order.index,
  }
  let at = order
  const seen = new Set([id])
  while (at.zone === 'children') {
    if (seen.has(at.parent) || seen.size > 127 || rows[at.parent]?.body.kind !== 'folder')
      return fallback
    seen.add(at.parent)
    at = rows[at.parent].order
  }
  if (
    rows[at.parent]?.body.kind !== 'space' ||
    (at.zone !== 'pinned' && (at.zone !== 'today' || seen.size > 1 || body.kind !== 'tab'))
  )
    return fallback
  return order
}

function materializeTab(
  id: string,
  body: TabInfo,
  prior: Tab | undefined,
  pinned: boolean,
  now: number,
): Tab {
  const taken = new Set<ID>()
  const pages = body.links.map((link) => {
    const old = prior?.pages.find(
      (p) => !taken.has(p.id) && ((pinned ? p.home?.url : undefined) ?? p.url) === link.url,
    )
    if (old) taken.add(old.id)
    const page = old ? { ...old } : pageFor(link.url, link.title)
    if (page.url === link.url) page.title = link.title
    if (body.links.length > 1 && link.pane) page.pane = { ...link.pane }
    else delete page.pane
    if (pinned)
      page.home = {
        url: link.url,
        title: link.title,
        favicon: old?.home?.favicon ?? (page.url === link.url ? page.favicon : undefined),
      }
    else delete page.home
    return page
  })
  return {
    ...prior,
    kind: 'tab',
    id,
    name: body.name,
    icon: body.icon,
    pages,
    axis: body.axis,
    weights: body.weights,
    activePage: prior && taken.has(prior.activePage) ? prior.activePage : pages[0].id,
    lastActive: prior?.lastActive ?? now,
    todayGroup: pinned ? undefined : body.group,
  }
}

// Reinsert local-only rows at their old positions. If a shared parent
// vanished, keep its local children in a Space using the same Profile.
function keepPrivate(
  current: Workspace,
  local: Sidebar,
  spaces: Space[],
  items: Record<ID, SidebarItem>,
) {
  const remaining = new Map(spaces.map((s) => [s.id, s]))
  const owners = new Map<ID, ID>()
  function assign(folders: ID[], profileId: ID) {
    for (const id of folders) {
      const child = items[id]
      if (child?.kind !== 'folder') continue
      owners.set(id, profileId)
      assign(child.children, profileId)
    }
  }
  for (const space of spaces) assign(space.pinned, space.profileId)
  function keep(original: Space, old: ID[], zone: 'pinned' | 'today', parent?: ID) {
    for (const [index, id] of old.entries()) {
      const last = current.items[id]
      if (local[id]) {
        if (last.kind === 'folder') keep(original, last.children, 'pinned', id)
        continue
      }
      // If the shared parent crossed a Profile boundary, the other
      // computer had no knowledge of this device's local-only child.
      // Leave the child in its original Profile, outside the moved folder.
      const folder = parent && owners.get(parent) === original.profileId ? items[parent] : undefined
      if (folder?.kind === 'folder') {
        folder.children.splice(Math.min(index, folder.children.length), 0, id)
        continue
      }
      let space = remaining.get(original.id) ?? spaces.find((s) => s.profileId === original.profileId)
      if (!space) {
        space = newSpace('Recovered', original.profileId)
        spaces.push(space)
      }
      const group = space[zone]
      group.splice(Math.min(index, group.length), 0, id)
    }
  }
  for (const space of current.spaces) {
    keep(space, space.pinned, 'pinned')
    keep(space, space.today, 'today')
  }
}

// A freshly installed second copy has two starter Spaces and three
// tutorial links. Preserve the links locally without doubling the default
// Spaces. An existing sidebar with web tabs always merges by identity.
export function joinBase(data: Workspace, rows: Sidebar): Workspace {
  const local = project(data)
  if (
    data.spaces.length !== 2 ||
    data.profiles.length !== 1 ||
    Object.keys(local).length !== 2 ||
    data.spaces[0].name !== 'Personal' ||
    data.spaces[1].name !== 'Work' ||
    Object.values(data.items).some((i) =>
      i.kind === 'folder'
        ? i.name !== 'Arc Basics' || !!i.github
        : i.pages.some((p) => !['arc://welcome', 'arc://basics', 'arc://shortcuts'].includes(p.url)),
    )
  )
    return data
  const ids = new Map<ID, ID>()
  for (const s of data.spaces) {
    const matches = Object.keys(rows).filter((id) => {
      const b = rows[id].body
      return b.kind === 'space' && b.name === s.name && b.icon === s.icon && same(local[s.id].body, b)
    })
    if (matches.length === 1) ids.set(s.id, matches[0])
  }
  if (!ids.size) return data
  return {
    ...data,
    lastSpaceId: ids.get(data.lastSpaceId) ?? data.lastSpaceId,
    spaces: data.spaces.map((s) => ({ ...s, id: ids.get(s.id) ?? s.id })),
    settings: {
      ...data.settings,
      defaultSpace: data.settings.defaultSpace
        ? (ids.get(data.settings.defaultSpace) ?? data.settings.defaultSpace)
        : undefined,
      defaultLittleSpace: data.settings.defaultLittleSpace
        ? (ids.get(data.settings.defaultLittleSpace) ?? data.settings.defaultLittleSpace)
        : undefined,
      routes: data.settings.routes.map((r) => ({ ...r, target: ids.get(r.target) ?? r.target })),
    },
  }
}

export function materialize(current: Workspace, rows: Sidebar, now = Date.now()) {
  const before = project(current)
  const keys = Object.keys(rows)
  if (keys.length === Object.keys(before).length && keys.every((id) => same(before[id], rows[id])))
    return current
  const prior = new Map(current.spaces.map((space) => [space.id, space]))
  const ordered = keys.sort(
    (a, b) => rows[a].order.index - rows[b].order.index || (a < b ? -1 : a > b ? 1 : 0),
  )
  const spaces: Space[] = []
  const items: Record<ID, SidebarItem> = {}
  const orders = new Map<ID, Order>()
  for (const [id, item] of Object.entries(current.items)) {
    if (before[id]) continue
    if (rows[id])
      throw Error('A synced item conflicts with a local-only item. Keep the local copy and relink sync.')
    items[id] = item
  }
  for (const id of ordered) {
    const body = rows[id].body
    if (before[id] && before[id].body.kind !== body.kind) throw Error('A synced item changed type.')
    if (body.kind !== 'space') continue
    const previous = prior.get(id)
    spaces.push({
      ...(previous ?? newSpace(body.name, current.profiles[0].id)),
      id,
      name: body.name,
      automaticName: body.automaticName,
      icon: body.icon,
      theme: body.theme,
      pinned: [],
      today: [],
    })
  }
  if (!spaces.length)
    throw Error('The combined sidebar would have no Spaces. Create a Space and try again.')
  numberUnnamedSpaces(spaces)
  const byId = new Map(spaces.map((s) => [s.id, s]))
  for (const id of ordered) {
    const { body } = rows[id]
    if (body.kind === 'space') continue
    const position = destination(rows, id, spaces[0].id)
    orders.set(id, position)
    const previous = current.items[id]
    items[id] =
      body.kind === 'folder'
        ? {
            kind: 'folder',
            id,
            name: body.name,
            ...(body.icon === undefined ? {} : { icon: body.icon }),
            open: previous?.kind === 'folder' ? previous.open : false,
            children: [],
          }
        : materializeTab(
            id,
            body,
            previous?.kind === 'tab' ? previous : undefined,
            position.zone !== 'today',
            now,
          )
  }
  for (const [id, { parent, zone }] of orders) {
    const item = items[parent]
    if (zone === 'children' && item?.kind === 'folder') item.children.push(id)
    else if (zone === 'today' || zone === 'pinned') byId.get(parent)![zone].push(id)
    else throw Error('Invalid position in synced sidebar.')
  }
  keepPrivate(current, before, spaces, items)
  const valid = new Set(spaces.map((s) => s.id))
  const { defaultSpace, defaultLittleSpace, routes } = current.settings
  // A remote restore or edit can return a tab that is still in this
  // computer's Archive. Keep that local snapshot independently restorable,
  // including its page identities and original navigation history.
  const archive = current.archive.some((entry) => items[entry.tab.id])
    ? current.archive.map((entry) =>
        items[entry.tab.id] ? { ...entry, tab: { ...entry.tab, id: uid() } } : entry,
      )
    : current.archive
  const next: Workspace = {
    ...current,
    archive,
    items,
    spaces,
    lastSpaceId: valid.has(current.lastSpaceId) ? current.lastSpaceId : spaces[0].id,
    settings: {
      ...current.settings,
      defaultSpace: defaultSpace && valid.has(defaultSpace) ? defaultSpace : undefined,
      defaultLittleSpace:
        defaultLittleSpace && valid.has(defaultLittleSpace) ? defaultLittleSpace : undefined,
      routes: routes.filter((r) => ['little', 'current'].includes(r.target) || valid.has(r.target)),
    },
  }
  if (current.tabTimes)
    next.tabTimes = Object.fromEntries(
      Object.entries(current.tabTimes).filter(([id]) => items[id]?.kind === 'tab'),
    )
  for (const s of spaces) if (s.activeId && !tabsIn(next, s).includes(s.activeId)) s.activeId = null
  return validateWorkspace(next)
}

function pagesIn(data: Workspace) {
  const pages = new Map<ID, ID>()
  const parents = new Map<ID, ID>()
  for (const space of data.spaces) {
    for (const id of tabsIn(data, space, false, false)) {
      const t = data.items[id]
      if (t.kind !== 'tab') continue
      if (!t.sleeping) parents.set(t.id, space.profileId)
      for (const p of t.pages) pages.set(p.id, space.profileId)
    }
  }
  return { pages, parents }
}
export function changes(current: Workspace, next: Workspace) {
  const patches: Patch[] = []
  for (const key of ['items', 'spaces', 'lastSpaceId', 'settings', 'archive', 'tabTimes'] as const) {
    if (current[key] !== next[key] && !same(current[key], next[key]))
      patches.push({ op: 'replace', path: [key], value: next[key] })
  }
  const before = pagesIn(current)
  const after = pagesIn(next)
  const removed = [...before.pages].filter(([id, p]) => after.pages.get(id) !== p).map(([id]) => id)
  // A pane can survive in a new split even as its old parent disappears.
  // Local Peeks belong to the tab, not a particular pane.
  const parents = [...before.parents].filter(([id, p]) => after.parents.get(id) !== p).map(([id]) => id)
  return { patches, removed, parents }
}
