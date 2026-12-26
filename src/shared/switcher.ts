import type { ID, Tab, Theme, Workspace, SidebarItem } from './types'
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

// A freshly duplicated pin is a recent tab before it is a live page.
// Keep this exception in the copying window, never in the saved sidebar.
export function switcherTab(tab: SidebarItem | undefined, copies: readonly ID[]): tab is Tab {
  return tab?.kind === 'tab' && (!tab.sleeping || copies.includes(tab.id))
}

export function recentTabs(
  data: Workspace,
  active: ID | undefined,
  mru: ID[],
  copies: readonly ID[] = [],
) {
  // The visible tab always occupies slot zero. A tab opened in the
  // background is otherwise as recent as one visited in the foreground.
  const tie = new Map(mru.map((id, i) => [id, i]))
  return Object.values(data.items)
    .filter((t) => switcherTab(t, copies))
    .sort(
      (a, b) =>
        Number(b.id === active) - Number(a.id === active) ||
        b.lastActive - a.lastActive ||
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
