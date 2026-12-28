import type { ID, Tab, Theme, Workspace, SidebarItem } from './types'
import { lastActive } from './tabTimes'
import { primaryPalette } from './colors'
import { hoverColor } from './siteTheme'
import { semanticColor, displayColor } from './gamut'

export function switcherHighlight(theme: Theme, dark: boolean, format: 'css' | 'hex' = 'hex') {
  const appearance = theme.appearance === 'auto' ? dark : theme.appearance === 'dark'
  const fill = appearance && theme.darkFill ? theme.darkFill : theme
  const specified = semanticColor(theme, appearance, 'hover', format)
  if (specified) return specified
  const tones = theme.palette ?? primaryPalette(fill.colors[0], fill.extended?.[0])
  const hover = hoverColor(tones, appearance)
  return format === 'hex'
    ? hover
    : displayColor(hover, tones.extended?.[appearance ? 'darkHover' : 'lightHover'])
}

// A duplicated pin can be a candidate before its first page has loaded.
export function switcherTab(tab: SidebarItem | undefined, pending: readonly ID[]): tab is Tab {
  return tab?.kind === 'tab' && (!tab.sleeping || pending.includes(tab.id))
}

export function recentTabs(
  data: Workspace,
  active: ID | undefined,
  session: {
    mru: readonly ID[]
    previousTabs: readonly { id?: ID }[]
    pendingTabs: readonly ID[]
  },
) {
  // Disk recency ranks Command Bar matches but doesn't make a tab live.
  // Include background opens immediately, keep visits across Spaces and
  // preserve cards when the browser discards an idle page to free memory.
  const { previousTabs, pendingTabs, mru } = session
  const candidates = new Set([active, ...previousTabs.map((t) => t.id), ...pendingTabs])
  const tie = new Map(mru.map((id, i) => [id, i]))
  return Array.from(candidates, (id) => (id ? data.items[id] : undefined))
    .filter((t) => switcherTab(t, pendingTabs))
    .sort(
      (a, b) =>
        Number(b.id === active) - Number(a.id === active) ||
        lastActive(data, b) - lastActive(data, a) ||
        (tie.get(a.id) ?? Infinity) - (tie.get(b.id) ?? Infinity),
    )
    .slice(0, 5)
    .map((t) => t.id)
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
