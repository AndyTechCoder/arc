import type { Axis, ID, Tab } from './types'
import { insertionWeights, layoutWeights, paneGap } from './splitLayout'
import { MAX_PANES } from './workspace'

export const rowSplitDelay = (1000 * 13) / 60
export type Placement = {
  kind: 'insert' | 'replace'
  index: number
  surface?: 'row' | 'pane'
  copy?: boolean
}
export type SplitDrop = Placement & {
  axis: Axis
  tabId: ID
  surface: 'row' | 'pane'
  count: number
}

// The floating tab keeps the proportions of the pane it would add,
// even over the middle of an existing pane (Replace). The two captured
// sizes constrain its long edge to 250 pt and its short edge to about
// 40% of the slot. Keep an icon and one line in unusually thin splits.
export function splitDragSize(rect: { width: number; height: number }, axis: Axis, panes: number) {
  const count = Math.min(MAX_PANES, panes)
  const slot = (length: number) => (length - (count - 1) * paneGap) / count
  const w = axis === 'horizontal' ? slot(rect.width) : rect.width
  const h = axis === 'vertical' ? slot(rect.height) : rect.height
  const short = Math.max(64, Math.round(Math.min(w, h) * Math.min(0.4, 250 / Math.max(w, h))))
  return w < h ? { width: short, height: 250 } : { width: 250, height: short }
}

export function rowDrop(tab: Tab, count: number, left: boolean): SplitDrop | undefined {
  if (tab.pages.length + count > MAX_PANES) return
  return {
    surface: 'row',
    kind: 'insert',
    axis: tab.pages.length > 1 ? tab.axis : 'horizontal',
    tabId: tab.id,
    count,
    index: left ? 0 : tab.pages.length,
  }
}

function range(factors: number[], axis: Axis, length: number, i: number, count = 1) {
  const weights = layoutWeights(factors, axis, length)
  const usable = length - paneGap * (weights.length - 1)
  const sum = (a: number, b: number) => weights.slice(a, b).reduce((acc, x) => acc + x, 0)
  const start = sum(0, i) * usable + paneGap * i
  const end = start + sum(i, i + count) * usable + paneGap * (count - 1)
  return { start, end }
}

export function previewWeights(drop: SplitDrop, tab: Tab) {
  if (drop.kind === 'replace') return tab.weights
  return insertionWeights(tab.weights, drop.index, drop.count)
}

// Coordinates relative to the page card. Once a pane opens under the
// pointer, its entire area remains a drop target, including near corners.
export function paneDrop(
  tab: Tab,
  count: number,
  rect: { width: number; height: number },
  x: number,
  y: number,
  prior?: SplitDrop,
): SplitDrop | undefined {
  const { width, height } = rect
  if (x < 0 || y < 0 || x > width || y > height || !count) return
  const base = { surface: 'pane' as const, tabId: tab.id, count }
  const canInsert = tab.pages.length + count <= MAX_PANES
  if (
    prior?.surface === 'pane' &&
    prior.tabId === tab.id &&
    prior.kind === 'insert' &&
    canInsert &&
    prior.count === count
  ) {
    const vertical = prior.axis === 'vertical'
    const open = range(
      previewWeights(prior, tab),
      prior.axis,
      vertical ? height : width,
      prior.index,
      count,
    )
    const position = vertical ? y : x
    if (position >= open.start && position <= open.end) return prior
  }
  if (tab.pages.length === 1) {
    // Leave a short dead area where a drag crosses the sidebar.
    if (!canInsert || x < 32) return
    const vertical = Math.min(y, height - y) < Math.min(x, width - x)
    const before = vertical ? y < height / 2 : x < width / 2
    return { ...base, kind: 'insert', axis: vertical ? 'vertical' : 'horizontal', index: before ? 0 : 1 }
  }
  const axis = tab.axis
  const position = axis === 'vertical' ? y : x
  const extent = axis === 'vertical' ? height : width
  for (let index = 0; index < tab.pages.length; index++) {
    const { start, end } = range(tab.weights, axis, extent, index)
    const edge = Math.min(28, (end - start) * 0.22)
    if (position < start + edge) {
      if (canInsert) return { ...base, axis, kind: 'insert', index }
      return
    }
    if (position <= end - edge) {
      if (count === 1) return { ...base, axis, kind: 'replace', index }
      return
    }
    if (position <= end + paneGap / 2) {
      if (canInsert) return { ...base, axis, kind: 'insert', index: index + 1 }
      return
    }
  }
  return undefined
}
