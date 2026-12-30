import type { Boost } from './types'
import type { Box } from './capture'
import { boostFonts, caseCycle, sizeCycle } from './boost'
import type { SystemMasks } from './systemSymbols'

export type BoostLayout = 'palette' | 'advanced' | 'code'
export type BoostPosition = { right: number; top: number }
export interface EditorModel {
  boost: Boost
  fresh: boolean
  canUndo: boolean
  origin?: string
  styleOrigin?: string
  editingZap: boolean
  picker: boolean
  selector?: { path: string; related?: string }
  dark: boolean
  animations: boolean
}

export interface EditorStart {
  model: EditorModel
  masks?: SystemMasks
  mac: boolean
}

export type EditorCommand =
  | 'undo'
  | 'redo'
  | 'gesture'
  | 'zap'
  | 'pick'
  | 'escape'
  | 'done'
  | 'hide'
  | 'copy'
  | 'copyRelated'
  | 'zapRelated'
  | 'devtools'
  | 'reload'
  | 'clearScript'
  | 'clearStyleDraft'
  | 'disableScript'
  | 'saved'
  | 'random'
  | 'reset'
  | 'delete'
  | 'list'

export type EditorAction =
  | { kind: 'command'; command: EditorCommand }
  | { kind: 'script'; origin: string; text: string }
  | { kind: 'style'; origin: string; text: string }
  | { kind: 'edit'; patch: Partial<Boost>; single: boolean }

export type BoostPanelEvent = { token: string; action: EditorAction; sequence: number }
export type BoostPanelRequest =
  | { kind: 'open'; token: string; model: EditorModel; peekTools?: 2 | 3 }
  | { kind: 'update'; token: string; model: EditorModel; sequence: number }
  | { kind: 'dispose'; token: string }

export type PanelInput =
  | { kind: 'ready' | 'drag' | 'end' | 'paint' }
  | { kind: 'move'; x: number; y: number }
  | { kind: 'action'; sequence: number; action: EditorAction }
  | { kind: 'layout'; layout: BoostLayout }
  | { kind: 'glass'; scale: number; opacity: number }

export function editorMenu(saved: boolean, edited: boolean) {
  return [
    { id: 'rename', label: 'Rename this Boost…', disabled: !saved },
    { id: 'random', label: 'Shuffle' },
    { id: 'reset', label: 'Reset all Edits', disabled: !edited },
    { id: 'delete', label: 'Delete this Boost', disabled: !saved },
    {},
    { id: 'list', label: 'All Boosts…' },
  ]
}

// Color and text changes never alter identity, attribution, site access,
// scripts or a Zap. Those are separate decisions in the owning window.
export function validBrush(patch: Partial<Boost>) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return false
  return Object.entries(patch).every(([key, value]) => {
    switch (key) {
      case 'name':
        return typeof value === 'string' && value.length <= 300 && !!value.trim()
      case 'css':
        return typeof value === 'string' && value.length <= 2_000_000
      case 'invert':
        return typeof value === 'boolean'
      case 'font':
        return value === '' || boostFonts.some(([, font]) => font === value)
      case 'case':
        return caseCycle.some((c) => c === value)
      case 'size':
        return sizeCycle.some((n) => n === value)
      case 'hue':
        return typeof value === 'number' && value >= 0 && value <= 360
      case 'darkOffset':
        return value === undefined || (typeof value === 'number' && Math.abs(value) <= 180)
      case 'strength':
        return value === undefined || (typeof value === 'number' && value >= 0 && value <= 1)
      case 'saturation':
      case 'brightness':
      case 'contrast':
        return typeof value === 'number' && value >= 0 && value <= 200
      default:
        return false
    }
  })
}

// In the Arc recordings the center of the palette is on the outside
// edge of the browser. At a display edge it sits ten points inside.
// Code grows to the left from the same trailing edge.
export function boostPosition(owner: Box): BoostPosition {
  return { right: Math.round(owner.x + owner.width + 91.5), top: owner.y + 215 }
}

// Peek's controls begin 19pt below the window edge. Each adds a
// 33pt button and a 10.5pt gap. Leave the last button's shadow clear.
export const peekClearance = (count: 2 | 3) => (count === 3 ? 154 : 110)
export const peekInset = (width: number) => Math.max(100, Math.ceil(width / 10) + 10) + 34
export function boostFrame(
  work: Box,
  at: BoostPosition,
  layout: BoostLayout,
  peek?: { owner: Box; tools: 2 | 3 },
) {
  const width = layout === 'code' ? 480 : 183
  const height = 588
  if (
    work.width < 500 ||
    work.height < height + 20 ||
    !Number.isFinite(at.right) ||
    !Number.isFinite(at.top)
  )
    return
  const fit = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)))
  let right = fit(at.right, work.x + 10 + width, work.x + work.width - 10)
  const top = fit(at.top, work.y + 10, work.y + work.height - 10 - height)
  if (peek && top < peek.owner.y + peekClearance(peek.tools) && top + height > peek.owner.y + 9) {
    // When the display pushes the panel up, clear the entire tool column
    // including the wider confirmation button and Advanced's side inset.
    const edge = peek.owner.x + peek.owner.width
    const before = edge - peekInset(peek.owner.width)
    if (right > before && right - width < edge + 10) {
      const after = edge + 44 + width
      right =
        before < work.x + 10 + width && after <= work.x + work.width - 10
          ? after
          : fit(before, work.x + 10 + width, work.x + work.width - 10)
    }
  }
  const expanded = layout === 'advanced'
  const windowWidth = expanded ? 250 : width
  const x = fit(right - width - (expanded ? 34 : 0), work.x, work.x + work.width - windowWidth)
  return {
    at: { right, top },
    frame: { x, y: top, width: windowWidth, height },
    inset: x + windowWidth - right,
  }
}
