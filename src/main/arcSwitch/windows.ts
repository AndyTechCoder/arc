import type { SwitchWindow } from '../../shared/arcSwitch'
import type { ID, Workspace } from '../../shared/types'
import { descendants, tabsIn, tabById } from '../../shared/workspace'
import { pruneListings } from '../../shared/folderListing'
import type { ArcWindow } from './layout'

type MappedTab = { id: ID; profile: ID; page?: ID }

function windowTab(frame: ArcWindow, tabs: Map<string, MappedTab>, valid: Set<ID>, profileId: ID) {
  // A tab number says a page belonged to the window, not that it was
  // selected. Resolve only an unambiguous best match among its pages.
  let latest = -1,
    best: MappedTab | undefined
  let tied = false
  for (const [key, { profile, when }] of frame.open) {
    const candidate = tabs.get(key)
    if (
      !candidate ||
      profile !== profileId ||
      candidate.profile !== profileId ||
      !valid.has(candidate.id)
    )
      continue
    if (when > latest) {
      latest = when
      best = candidate
      tied = false
    } else if (when === latest && best?.id !== candidate.id) tied = true
    else if (when === latest && best?.page !== candidate.page) best = { id: candidate.id, profile }
  }
  return tied ? undefined : best
}

export function restoreLayouts(
  data: Workspace,
  frames: ArcWindow[],
  primary: ID,
  reopen: boolean,
  tabs: Map<string, MappedTab>,
  folders: Map<string, ID>,
  todayGroups: Map<string, ID>,
) {
  const windows: SwitchWindow[] = []
  // A split Favorite has one live set of pages, even if several Spaces
  // remember it. Rank visible Spaces front to back before hidden ones.
  const focusedPanes = new Map<ID, { priority: number; page: ID }>()
  const eligible = new Map(data.spaces.map((s) => [s.id, new Set(tabsIn(data, s))]))
  for (const [index, frame] of frames.entries()) {
    const space = index
      ? data.spaces.find((s) => s.arcSpaceId && s.arcSpaceId === frame.focus)
      : data.spaces.find((s) => s.id === primary)
    if (!space) continue
    const listing: {
      folders: Record<ID, boolean>
      collapsed: Record<ID, boolean>
      foldedGroups?: Record<ID, boolean>
      peeked: Record<ID, ID[]>
    } = { folders: {}, collapsed: {}, peeked: {} }
    for (const key of frame.folded) {
      const group = todayGroups.get(key)
      if (group && !frame.expanded.has(key)) (listing.foldedGroups ??= {})[group] = true
    }
    for (const [original, id] of folders) {
      const open = frame.expanded.has(original)
      const folder = data.items[id]
      if (folder?.kind !== 'folder') continue
      if (open !== folder.open) listing.folders[id] = open
      const peeked = frame.peeked.get(original)
      if (reopen && !open && peeked) {
        // A saved reference can predate a move. Do not wake an unrelated
        // tab before the regular listing cleanup has a chance to drop it.
        const members = new Set(descendants(data, folder.children))
        const visible = [...new Set(peeked.flatMap((k) => tabs.get(k)?.id ?? []))].filter((child) =>
          members.has(child),
        )
        for (const child of visible) {
          const tab = tabById(data, child)
          if (tab) tab.sleeping = false
        }
        listing.peeked[id] = visible
      }
    }
    pruneListings(data, listing)
    const selection: SwitchWindow['selection'] = {}
    const selectedPanes: Record<ID, ID> = {}
    const dates = new Map<ID, { when: number; page?: ID }>()
    if (reopen)
      for (const [key, when] of frame.dates) {
        const t = tabs.get(key)
        if (!t) continue
        const prior = dates.get(t.id)
        if (!prior || when > prior.when) dates.set(t.id, { when, page: t.page })
        else if (when === prior.when && prior.page !== t.page) delete prior.page
      }
    for (const s of data.spaces) {
      const collapsed = !!s.arcSpaceId && frame.collapsed.has(s.arcSpaceId)
      if (collapsed !== s.collapsed) listing.collapsed[s.id] = collapsed
      const key = s.arcSpaceId && frame.recent.get(s.arcSpaceId)
      let active = s.activeId
      if (reopen) {
        const exact = key && tabs.get(key)
        const valid = eligible.get(s.id)!
        let target = exact && exact.profile === s.profileId && valid.has(exact.id) ? exact : undefined
        if (!target) {
          let when = 0
          for (const id of valid) {
            const last = dates.get(id)
            if (last && last.when > when) {
              target = { id, profile: s.profileId, page: last.page }
              when = last.when
            }
          }
        }
        if (!target && frame.focus && frame.focus === s.arcSpaceId)
          target = windowTab(frame, tabs, valid, s.profileId)
        if (target) active = target.id
        if (index === 0) s.activeId = active
        const tab = active && tabById(data, active)
        if (tab) {
          tab.sleeping = false
          if (tab.pages.length > 1) {
            // Keep the original split focus as each window's fallback
            // until every saved selection has been resolved.
            const page = target?.page ?? tab.activePage
            selectedPanes[s.id] = page
            const priority = s === space ? index : frames.length + index
            if (priority < (focusedPanes.get(tab.id)?.priority ?? Infinity))
              focusedPanes.set(tab.id, { priority, page })
          }
        }
      }
      selection[s.id] = reopen ? active : null
    }
    windows.push({
      spaceId: space.id,
      stayOnTop: frame.stayOnTop,
      selection,
      ...(Object.keys(selectedPanes).length ? { selectedPanes } : {}),
      layout: { ...frame.layout, ...listing },
    })
  }
  for (const [id, { page }] of focusedPanes) tabById(data, id)!.activePage = page
  return windows
}
