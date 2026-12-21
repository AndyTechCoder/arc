import type { SwitchWindow } from '../../shared/arcSwitch'
import type { ID, Workspace } from '../../shared/types'
import { tabsIn, tabById } from '../../shared/workspace'
import { pruneListings } from '../../shared/folderListing'
import type { ArcWindow } from './layout'

export function restoreLayouts(
  data: Workspace,
  frames: ArcWindow[],
  primary: ID,
  reopen: boolean,
  tabs: Map<string, { id: ID; profile: ID }>,
  folders: Map<string, ID>,
) {
  const windows: SwitchWindow[] = []
  const eligible = new Map(data.spaces.map((s) => [s.id, new Set(tabsIn(data, s))]))
  for (const [index, frame] of frames.entries()) {
    const space = index
      ? data.spaces.find((s) => s.arcSpaceId && s.arcSpaceId === frame.focus)
      : data.spaces.find((s) => s.id === primary)
    if (!space) continue
    const listing: {
      folders: Record<ID, boolean>
      collapsed: Record<ID, boolean>
      peeked: Record<ID, ID[]>
    } = { folders: {}, collapsed: {}, peeked: {} }
    for (const [original, id] of folders) {
      const open = frame.expanded.has(original)
      const folder = data.items[id]
      if (folder?.kind !== 'folder') continue
      if (open !== folder.open) listing.folders[id] = open
      const peeked = frame.peeked.get(original)
      if (reopen && !open && peeked) {
        const visible = [...new Set(peeked.flatMap((k) => tabs.get(k)?.id ?? []))]
        for (const child of visible) {
          const tab = tabById(data, child)
          if (tab) tab.sleeping = false
        }
        listing.peeked[id] = visible
      }
    }
    pruneListings(data, listing)
    const selection: SwitchWindow['selection'] = {}
    const dates = new Map<ID, number>()
    if (index > 0 && reopen)
      for (const [k, v] of frame.dates) {
        const t = tabs.get(k)
        if (t) dates.set(t.id, Math.max(dates.get(t.id) ?? 0, v))
      }
    for (const s of data.spaces) {
      const collapsed = !!s.arcSpaceId && frame.collapsed.has(s.arcSpaceId)
      if (collapsed !== s.collapsed) listing.collapsed[s.id] = collapsed
      const key = s.arcSpaceId && frame.recent.get(s.arcSpaceId)
      let active = s.activeId
      if (reopen) {
        const exact = key && tabs.get(key)
        const valid = eligible.get(s.id)!
        if (exact && exact.profile === s.profileId && valid.has(exact.id)) active = exact.id
        else if (dates.size) {
          let when = 0
          for (const id of valid) {
            const v = dates.get(id) ?? 0
            if (v > when) {
              active = id
              when = v
            }
          }
        }
        if (active) {
          const tab = tabById(data, active)
          if (tab) tab.sleeping = false
        }
      }
      selection[s.id] = reopen ? active : null
    }
    windows.push({ spaceId: space.id, selection, layout: { ...frame.layout, ...listing } })
  }
  return windows
}
