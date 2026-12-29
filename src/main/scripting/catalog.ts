import type { WindowState } from '../../shared/bridge'
import type { Workspace, Mode, Page } from '../../shared/types'
import { descendants, pageInSpace, profileFor, spaceById, tabById } from '../../shared/workspace'
import type { Item, Property } from './terms'

// AppKit also orders hidden windows and panels. Omit gaps left by
// non-browser windows. Use focus history only when there is no native
// rank, such as a BrowserWindow whose NSView is still being attached.
export function windowSequence<T extends { lastFocus?: number }>(windows: T[], positions?: number[]) {
  return windows
    .map((ctx, i) => {
      const position = positions?.[i] ?? -1
      return { ctx, rank: position < 0 ? Infinity : position }
    })
    .sort((a, b) => a.rank - b.rank || (b.ctx.lastFocus ?? 0) - (a.ctx.lastFocus ?? 0))
    .map(({ ctx }) => ctx)
}

export interface WindowSnapshot {
  id: string
  mode: Mode
  state: WindowState
  data: Workspace
  fields: Record<string, Property>
  pages: Map<string, { loading: boolean; title: string }>
}

function tab(entry: Page, id: string, parent: Item, location: string, snapshot: WindowSnapshot): Item {
  const live = snapshot.pages.get(entry.id)
  return {
    id,
    kind: 'tAbB',
    parent,
    children: {},
    fields: {
      'ID  ': id,
      pnam: live?.title || entry.title || entry.url,
      'URL ': entry.url,
      ldng: live?.loading ?? false,
      loca: location,
    },
  }
}

export function catalog(
  name: string,
  version: string,
  frontmost: boolean,
  snapshots: WindowSnapshot[],
): Item {
  const root: Item = {
    kind: 'capp',
    id: '',
    fields: { pnam: name, vers: version, pisf: frontmost },
    children: {},
  }
  root.children.WiND = snapshots.map((snapshot, index) => {
    const { id, mode, data, state, fields } = snapshot
    const privateWindow = mode === 'incognito'
    const window: Item = {
      kind: 'WiND',
      id,
      parent: root,
      fields: {
        ...fields,
        'ID  ': id,
        pidx: index + 1,
        inco: privateWindow,
        mode: privateWindow ? 'incognito' : 'normal',
        acTa: null,
        acSp: null,
      },
      children: { sPaC: [], tAbB: [] },
    }
    if (privateWindow) {
      // Apple Events can create and close private windows but never
      // enumerate their titles, open URLs or current page.
      window.fields.pnam = 'Incognito'
      return window
    }
    if (mode === 'little') {
      if (state.little) {
        const little = tab(state.little, state.little.id, window, 'unpinned', snapshot)
        window.children.tAbB = [little]
        window.fields.acTa = little
        window.fields.pnam = little.fields.pnam
      }
      return window
    }
    const active = spaceById(data, state.spaceId)
    const selected =
      state.selected?.[active.id] === undefined ? active.activeId : state.selected[active.id]
    const spaces: Item[] = data.spaces.map((s) => {
      const space: Item = {
        id: s.id,
        kind: 'sPaC',
        parent: window,
        fields: { 'ID  ': s.id, pnam: s.name },
        children: {},
      }
      if (s.id === active.id) window.fields.acSp = space
      const tabs: Item[] = []
      const collect = (ids: string[], location: string) => {
        for (const id of ids) {
          const row = tabById(data, id)
          if (!row) continue
          const entry = tab(pageInSpace(row, s, state), id, space, location, snapshot)
          if (s.id === active.id && selected === id) {
            window.fields.acTa = entry
            window.fields.pnam = entry.fields.pnam
          }
          tabs.push(entry)
        }
      }
      collect(profileFor(data, s).favorites, 'topApp')
      collect(descendants(data, s.pinned), 'pinned')
      collect(s.today, 'unpinned')
      space.children.tAbB = tabs
      return space
    })
    // Spaces keep their sidebar order. The window's flat tab collection
    // begins with the current Space, counting shared Favorites just once.
    window.children.sPaC = spaces
    const all = new Map<string, Item>()
    for (const space of [spaces.find((s) => s.id === active.id)!, ...spaces]) {
      for (const entry of space.children.tAbB!) if (!all.has(entry.id)) all.set(entry.id, entry)
    }
    window.children.tAbB = [...all.values()]
    return window
  })
  return root
}
