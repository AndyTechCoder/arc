import type { ID, Profile, Workspace } from './types'
import { withTabTimes } from './tabTimes'
import { uid, validateWorkspace } from './workspace'
import { dict, readLocalTheme } from './arcFormat'
import { cloneTheme, emptyTheme, usableTheme } from './themes'

export type BackupReason = 'automatic' | 'manual' | 'restore' | 'sync'
export type SidebarCopy = {
  format: 'arc-rebuilt-sidebar-v1'
  spaces: Workspace['spaces']
  items: Workspace['items']
  lastSpaceId: ID
  profiles: Pick<Profile, 'id' | 'favorites' | 'dismissedFavorites'>[]
}

export interface BackupEntry {
  id: string
  reason: BackupReason
  when: number
  bytes: number
}
export interface BackupPreview {
  spaces: { name: string; icon: string; profile: string; tabs: number; folders: number }[]
  favorites: number
  links: number
  tabs: number
}

export function sidebarCopy(data: Workspace): SidebarCopy {
  // Never roll back preferences, network permissions, executable Boosts or
  // account data. History and closed tabs have their own independent lifetimes.
  const { spaces, items, profiles, lastSpaceId } = withTabTimes(data)
  const used = new Set(spaces.map((s) => s.profileId))
  return {
    format: 'arc-rebuilt-sidebar-v1',
    spaces,
    items,
    lastSpaceId,
    profiles: profiles
      .filter((p) => used.has(p.id) || p.favorites.length)
      .map(({ id, favorites, dismissedFavorites }) => ({
        id,
        favorites,
        dismissedFavorites,
      })),
  }
}

// Only run on a private copy read from disk. A missing accent must not
// discard a newer sidebar in favor of the previous backup. Keep every
// usable theme untouched, including extended colors and future fields.
export function repairSpaceThemes(spaces: Workspace['spaces']) {
  let repaired = false
  for (const space of spaces) {
    if (usableTheme(space.theme)) continue
    const raw = dict(space.theme)
    // An invalid light fill can still have a valid dark fill and palette.
    const decoded =
      readLocalTheme(raw) ??
      (Object.keys(raw).length ? readLocalTheme({ ...raw, colors: [] }) : undefined) ??
      cloneTheme(emptyTheme)
    // When just an accent is missing, avoid normalizing any other field.
    const patched = {
      ...space.theme,
      accent: decoded.accent,
      ...(decoded.darkFill &&
        space.theme?.darkFill && {
          darkFill: { ...space.theme.darkFill, accent: decoded.darkFill.accent },
        }),
    }
    space.theme = usableTheme(patched) ? patched : decoded
    repaired = true
  }
  return repaired
}

export function restoredWorkspace(current: Workspace, copy: SidebarCopy, now = Date.now()): Workspace {
  if (
    copy?.format !== 'arc-rebuilt-sidebar-v1' ||
    !Array.isArray(copy.profiles) ||
    !Array.isArray(copy.spaces)
  )
    throw Error('The selected backup is not a sidebar.')
  const { spaces, items, profiles, lastSpaceId } = structuredClone(copy)
  repairSpaceThemes(spaces)
  const live = new Map(current.profiles.map((p) => [p.id, p]))
  const entries = new Map(profiles.map((p) => [p.id, p]))
  for (const { id } of profiles)
    if (!live.has(id)) throw Error('A Profile in this backup has been removed.')
  const targets = new Set([...spaces.map((s) => s.id), 'little', 'current'])
  const { defaultSpace, defaultLittleSpace, routes } = current.settings
  const next: Workspace = {
    ...current,
    tabTimes: undefined,
    settings: {
      ...current.settings,
      defaultSpace: defaultSpace && targets.has(defaultSpace) ? defaultSpace : undefined,
      defaultLittleSpace:
        defaultLittleSpace && targets.has(defaultLittleSpace) ? defaultLittleSpace : undefined,
      routes: routes.filter((r) => targets.has(r.target)),
    },
    items,
    spaces,
    lastSpaceId,
    profiles: current.profiles.map((profile) => {
      const saved = entries.get(profile.id)
      return {
        ...profile,
        favorites: saved?.favorites ?? [],
        dismissedFavorites: saved ? saved.dismissedFavorites : profile.dismissedFavorites,
      }
    }),
  }
  validateWorkspace(next)
  // An archived tab can be opened independently after a restore. Never
  // make its ID or a stale guest's page ID refer to two different tabs.
  const conflicts = new Map<ID, ID>()
  for (const { tab } of current.archive) if (items[tab.id]) conflicts.set(tab.id, uid())
  const target = (id: ID) => conflicts.get(id) ?? id
  const pages = new Map<ID, ID>()
  for (const item of Object.values(items)) {
    if (item.kind === 'folder') {
      item.children = item.children.map(target)
      // Restoring a deleted live folder must not reinstate a network search.
      const existing = current.items[item.id]
      item.github = existing?.kind === 'folder' && item.github ? existing.github : undefined
      continue
    }
    // Do not resurrect stale review details after the user disconnected,
    // moved or removed a Live Folder. Only retain a current local match.
    if (item.savedPull) {
      const currentItem = current.items[item.id]
      const saved = currentItem?.kind === 'tab' && currentItem.savedPull
      if (
        !saved ||
        saved.profileId !== item.savedPull.profileId ||
        saved.folderId !== item.savedPull.folderId ||
        saved.url !== item.savedPull.url
      )
        delete item.savedPull
      else item.savedPull = saved
    }
    if (item.pull) {
      const source = current.items[item.pull.managedBy]
      if (source?.kind !== 'folder' || !source.github) delete item.pull
    }
    if (item.referrerId) item.referrerId = target(item.referrerId)
    for (const page of item.pages) {
      const id = uid()
      pages.set(page.id, id)
      if (item.activePage === page.id) item.activePage = id
      page.id = id
    }
    if (conflicts.has(item.id)) {
      delete items[item.id]
      item.id = target(item.id)
      items[item.id] = item
    }
  }
  for (const item of Object.values(items)) {
    if (item.kind !== 'tab') continue
    for (const page of item.pages)
      if (page.referrerPageId) page.referrerPageId = pages.get(page.referrerPageId)
  }
  for (const profile of next.profiles) profile.favorites = profile.favorites.map(target)
  for (const space of next.spaces) {
    space.pinned = space.pinned.map(target)
    space.today = space.today.map(target)
    if (space.activeId) space.activeId = target(space.activeId)
    // Recovery could be weeks after the last visit. Give unpinned tabs
    // their usual lifetime instead of immediately auto-archiving them.
    for (const id of space.today) {
      const tab = items[id]
      if (tab.kind === 'tab') tab.lastActive = now
    }
  }
  return validateWorkspace(next)
}

export function backupPreview(data: Workspace): BackupPreview {
  const all = Object.values(data.items).filter((t) => t.kind === 'tab')
  const spaces = data.spaces.map((s) => {
    let tabs = 0,
      folders = 0
    function count(id: ID) {
      const item = data.items[id]
      if (item.kind === 'tab') tabs++
      else {
        folders++
        item.children.forEach(count)
      }
    }
    s.today.forEach(count)
    s.pinned.forEach(count)
    return {
      name: s.name,
      icon: s.icon,
      profile: data.profiles.find((p) => p.id === s.profileId)!.name,
      tabs,
      folders,
    }
  })
  return {
    spaces,
    tabs: all.length,
    favorites: data.profiles.reduce((n, p) => n + p.favorites.length, 0),
    links: all.reduce((n, t) => n + t.pages.length, 0),
  }
}
