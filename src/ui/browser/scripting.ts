import type { Events, ScriptAction } from '../../shared/bridge'
import type { Position, Workspace } from '../../shared/types'
import { listAt, locate, MAX_FAVORITES, pageInSpace, tabById, tabsIn } from '../../shared/workspace'
import { webURL } from '../../shared/urls'
import { current, get, request } from '../store'
import { closeTabs, focusSpace, focusTab, guestAction, moveTo, openURL, replacePage } from './navigation'

// Recheck the stable anchor in the window at commit time. A stale
// request must never fall back to a different Space, group or Profile.
function insertion(
  data: Workspace,
  action: Extract<ScriptAction, { type: 'create' }>,
): Position | undefined {
  const { spaceId, placement, zone } = action
  let dest: Position = { spaceId, zone: zone ?? 'today' }
  if (placement && 'anchor' in placement) {
    const row = tabById(data, placement.anchor)
    const at = row && locate(data, row.id, spaceId)
    if (!at || at.spaceId !== spaceId || at.index === undefined || (zone && at.zone !== zone)) return
    dest = { ...at, index: at.index + (placement.side === 'after' ? 1 : 0) }
  }
  const list = listAt(data, dest)
  if (!list || (dest.zone === 'favorites' && list.length >= MAX_FAVORITES)) return
  if (placement && 'edge' in placement) dest.index = placement.edge === 'last' ? list.length : 0
  return dest
}

async function perform(action: ScriptAction) {
  const s = get()
  const space = s.data.spaces.find((entry) => entry.id === action.spaceId)
  if (!space || s.intro || s.permissions.length || s.options.mode === 'incognito') return
  if (action.type === 'focus') {
    focusSpace(space.id)
    return { id: space.id }
  }
  if (action.type === 'create') {
    if (action.url !== 'arc://newtab' && !webURL(action.url)) return
    const destination = insertion(s.data, action)
    if (!destination || (s.options.mode === 'blank' && destination.zone !== 'today')) return
    openURL(action.url, { destination })
    const id = current().tab?.id
    return id && !s.data.items[id] ? { id } : undefined
  }
  const tab = tabById(s.data, action.tabId)
  const page =
    s.options.mode === 'little'
      ? s.little?.id === action.tabId
        ? s.little
        : undefined
      : tab && tabsIn(s.data, space).includes(tab.id)
        ? pageInSpace(tab, space, s)
        : undefined
  if (!page) return
  switch (action.type) {
    case 'select':
      if (tab) focusTab(tab.id, page.id, space.id)
      break
    case 'move': {
      if (!tab || s.options.mode === 'little') return
      const at = locate(s.data, tab.id, space.id)
      if (!at || at.spaceId !== space.id) return
      if (at.zone === action.zone) break
      if (s.options.mode === 'blank') return
      const dest = { spaceId: space.id, zone: action.zone }
      if (dest.zone === 'favorites' && (listAt(s.data, dest)?.length ?? MAX_FAVORITES) >= MAX_FAVORITES)
        return
      await moveTo([tab.id], dest)
      const moved = locate(get().data, tab.id, space.id)
      if (moved?.spaceId !== space.id || moved.zone !== dest.zone) return
      break
    }
    case 'set':
      if (!webURL(action.url)) return
      await replacePage(page.id, action.url)
      break
    case 'close':
      if (!tab || !(await closeTabs([tab.id]))) return
      break
    default:
      if (!s.awake[page.id]?.guestId) return
      await guestAction(action.type, page)
  }
  return { id: action.tabId }
}

export async function runScriptAction({ ticket, action }: Events['script']) {
  const result = await perform(action).catch(() => undefined)
  await request('scriptReply', { ticket, ok: !!result, id: result?.id })
}
