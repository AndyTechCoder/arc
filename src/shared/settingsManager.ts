import type { WindowState } from './bridge'
import { settingsURL, type SettingsRoute } from './browserSettings'
import type { ManagerSection } from './savedData'
import type { Workspace } from './types'
import { activePage, tabById, tabsIn } from './workspace'

export const savedSections = {
  passwords: 'passwords',
  payments: 'cards',
  addresses: 'addresses',
} as const satisfies Partial<Record<SettingsRoute, ManagerSection>>

// The renderer can ask for the manager belonging to the current page. It
// can't specify a different Profile or section or receive any saved items.
export function managerForPage(data: Workspace, state: WindowState, pageId: string) {
  if (!pageId || state.activePageId !== pageId || state.menu?.peek) return
  const space = data.spaces.find((s) => s.id === state.spaceId)
  if (!space) return
  const selection = state.selected?.[space.id]
  const tab = tabById(data, selection === undefined ? space.activeId : selection)
  if (!tab || !tabsIn(data, space).includes(tab.id)) return
  const page = activePage(tab)
  if (page?.id !== pageId) return
  for (const key of Object.keys(savedSections) as (keyof typeof savedSections)[])
    if (page.url === settingsURL(key)) return { profileId: space.profileId, section: savedSections[key] }
  return undefined
}
