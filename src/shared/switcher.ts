import type { ID, Tab, Theme, Workspace, SidebarItem } from './types'
import { primaryPalette } from './colors'
import { hoverColor } from './siteTheme'
import { semanticColor } from './gamut'

export function switcherHighlight(theme: Theme, dark: boolean, format: 'css' | 'hex' = 'hex') {
  const appearance = theme.appearance === 'auto' ? dark : theme.appearance === 'dark'
  const fill = appearance && theme.darkFill ? theme.darkFill : theme
  const specified = semanticColor(theme, appearance, 'hover', format)
  if (specified) return specified
  const tones = theme.palette ?? primaryPalette(fill.colors[0], fill.extended?.[0])
  return hoverColor(tones, appearance, format)
}

// A duplicated pin can be a candidate before its first page has loaded.
export function switcherTab(tab: SidebarItem | undefined, pending: readonly ID[]): tab is Tab {
  return tab?.kind === 'tab' && (!tab.sleeping || pending.includes(tab.id))
}

// Sidebar visit times are shared across windows. Keep this window's
// foreground visits and background opens in one sequence, independent
// of the system clock and of which window last owned a live page.
export function rememberRecent(order: readonly ID[], ids: readonly ID[]) {
  // Leave room for 80 visits alongside a full queue of 80 background opens.
  return Array.from(new Set([...ids, ...order])).slice(0, 160)
}

export function recentTabs(
  data: Workspace,
  active: ID | undefined,
  session: {
    recentOrder: readonly ID[]
    pendingTabs: readonly ID[]
  },
) {
  const { pendingTabs, recentOrder } = session
  const result: ID[] = []
  for (const id of [active, ...recentOrder]) {
    if (!id || result.includes(id) || !switcherTab(data.items[id], pendingTabs)) continue
    result.push(id)
    if (result.length === 5) break
  }
  return result
}
export function switcherIndex(count: number, direction: number, previous?: number) {
  if (!count) return 0
  const start = previous ?? (direction < 0 ? 0 : -1)
  return (start + direction + count) % count
}
export function switcherSize(
  count: number,
  windowWidth: number,
  windowHeight: number,
  pixelRatio: number,
) {
  const width = 31 + count * 182 + (count === 2 && pixelRatio >= 1.5 ? 0.5 : 0)
  const scale = Math.min(1, (windowWidth - 24) / width, (windowHeight - 24) / 190)
  return {
    scale,
    x: Math.floor((windowWidth - width * scale) / 2),
    y: Math.round((windowHeight - 190 * scale) / 2),
  }
}
