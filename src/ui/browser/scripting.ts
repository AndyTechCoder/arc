import type { Events, ScriptAction } from '../../shared/bridge'
import { activePage, tabById, tabsIn } from '../../shared/workspace'
import { webURL } from '../../shared/urls'
import { current, get, request } from '../store'
import { closeTabs, focusSpace, focusTab, guestAction, openURL, replacePage } from './navigation'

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
    openURL(action.url, { destination: { spaceId: space.id, zone: 'today' } })
    const id = current().tab?.id
    return id ? { id } : undefined
  }
  const tab = tabById(s.data, action.tabId)
  const page =
    s.options.mode === 'little'
      ? s.little?.id === action.tabId
        ? s.little
        : undefined
      : tab && tabsIn(s.data, space).includes(tab.id)
        ? activePage(tab)
        : undefined
  if (!page) return
  switch (action.type) {
    case 'select':
      if (tab) focusTab(tab.id, page.id, space.id)
      break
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
