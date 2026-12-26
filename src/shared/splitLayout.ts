import type { Axis, ID, Tab } from './types'

export const paneGap = 10
export const minimumPane = 220
const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
export function normalise(weights: number[]) {
  const sum = total(weights)
  return sum > 0 ? weights.map((v) => v / sum) : weights.map(() => 1 / weights.length)
}

export function expandedWeights(count: number, selected: number) {
  return Array.from({ length: count }, (_, i) => (i === selected ? 1 : 0))
}

export function insertionWeights(old: number[], index: number, count: number) {
  const next = old.map((w) => w * old.length)
  next.splice(index, 0, ...Array<number>(count).fill(1))
  return normalise(next)
}

function limits(count: number, axis: Axis, room: number) {
  // Stacked panes above a divider include it in their 220 pt minimum.
  const min = Array.from({ length: count }, (_, i) =>
    axis === 'vertical' && i < count - 1 ? minimumPane - paneGap : minimumPane,
  )
  const need = total(min)
  // A small window can have less than 220 points per pane. All its
  // documents must stay reachable, even the ones with a saved zero.
  return room < need ? min.map((v) => (v * room) / need) : min
}

export function paneLengths(weights: number[], axis: Axis, length: number, scale = 1) {
  const n = weights.length
  const room = Math.max(0, length - paneGap * (n - 1))
  const min = limits(n, axis, room)
  const lengths = Array<number>(n).fill(0)
  const flex = new Set(weights.keys())
  let free = room
  // Recalculate shares whenever a pane has hit its floor. This keeps a
  // saved 1/0 split pinned to a physical minimum at every window width.
  while (flex.size) {
    const sum = total([...flex].map((i) => weights[i]))
    for (const i of flex) lengths[i] = sum > 0 ? (free * weights[i]) / sum : free / flex.size
    const bounded = [...flex].filter((i) => lengths[i] < min[i])
    if (!bounded.length) break
    for (const i of bounded) {
      lengths[i] = min[i]
      free -= min[i]
      flex.delete(i)
    }
  }
  // Round boundaries instead of widths. Independent rounding loses a
  // pixel from thirds and leaves a visible seam on the outer edge.
  let offset = 0
  const snap = (v: number) => Math.round(v * scale) / scale
  return lengths.map((value) => {
    const start = snap(offset)
    offset += value
    return snap(offset) - start
  })
}

export function layoutWeights(weights: number[], axis: Axis, length: number, scale = 1) {
  return weights.length < 2 || !length ? weights : normalise(paneLengths(weights, axis, length, scale))
}

// Begin a divider drag at the rendered seam, which may be far away from
// the raw factor of an expanded pane. Other zero-weight panes stay fixed.
export function slideDivider(
  weights: number[],
  axis: Axis,
  length: number,
  index: number,
  delta: number,
  canSnap: boolean,
  scale = 1,
) {
  if (index < 1 || index >= weights.length || !Number.isFinite(delta)) return { weights, snapped: false }
  const sizes = paneLengths(weights, axis, length, scale)
  const min = limits(weights.length, axis, total(sizes))
  const pair = sizes[index - 1] + sizes[index]
  const proposed = sizes[index - 1] + delta
  const snapped = canSnap && Math.abs(proposed - pair / 2) < 6
  const left = Math.max(min[index - 1], Math.min(pair - min[index], snapped ? pair / 2 : proposed))
  if (Math.abs(left - sizes[index - 1]) < 0.5 / scale) return { weights, snapped }
  sizes[index - 1] = left
  sizes[index] = pair - left
  const shares = sizes.map((size, i) =>
    weights[i] === 0 && i !== index - 1 && i !== index ? 0 : Math.max(0, size),
  )
  return { weights: normalise(shares), snapped }
}

// A double click moves just this seam to the midpoint of the two visible
// panes. Their weights can be zero or clamped at the per-pane minimum.
export function balanceDivider(weights: number[], axis: Axis, length: number, index: number, scale = 1) {
  if (index < 1 || index >= weights.length) return weights
  const lengths = paneLengths(weights, axis, length, scale)
  const delta = (lengths[index] - lengths[index - 1]) / 2
  return slideDivider(weights, axis, length, index, delta, true, scale).weights
}

export function samePaneLayout(source: Tab, active?: Tab) {
  return (
    active?.id === source.id &&
    active.axis === source.axis &&
    active.pages.length === source.pages.length &&
    active.pages.every(
      (page, i) => page.id === source.pages[i].id && active.weights[i] === source.weights[i],
    )
  )
}

export function movePane(tab: Tab, page: ID, to: number) {
  const from = tab.pages.findIndex((p) => p.id === page)
  if (from < 0 || !Number.isInteger(to) || to < 0 || to >= tab.pages.length || to === from) return false
  tab.pages.splice(to, 0, tab.pages.splice(from, 1)[0])
  tab.weights.splice(to, 0, tab.weights.splice(from, 1)[0])
  return true
}

// Use the undisturbed divider positions. Sliding a neighbour out of the
// way must never move the threshold back underneath a stationary pointer.
export function paneDragIndex(lengths: number[], at: number, prior: number) {
  let edge = -paneGap / 2
  for (let i = 0; i < lengths.length - 1; i++) {
    edge += lengths[i] + paneGap
    if (at < edge + (prior <= i ? 7 : -7)) return i
  }
  return lengths.length - 1
}

export function previewPaneOrder(lengths: number[], from: number, to: number) {
  const order = lengths.map((_, i) => i)
  order.splice(to, 0, order.splice(from, 1)[0])
  let start = 0
  const offsets = Array<number>(order.length)
  for (const index of order) {
    offsets[index] = start
    start += lengths[index] + paneGap
  }
  return offsets
}
