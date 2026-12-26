import type { Appearance, Theme } from './types'
import type { Box } from './capture'

export type ThemePanelRequest =
  | { kind: 'open'; token: string; space: string; right: number; width: number; y: number }
  | { kind: 'dismiss' | 'dispose'; token: string }

export type ThemePanelChange =
  | { kind: 'theme'; value: Theme }
  | { kind: 'appearance'; value: Appearance }
  | { kind: 'page'; value: number }
  | { kind: 'done' }

export type ThemePanelEvent = ThemePanelChange & { token: string }
export type ThemePanelInput =
  ThemePanelChange | { kind: 'ready' | 'tick' } | { kind: 'glass'; scale: number; dark: boolean }
export interface ThemePanelModel {
  value: Theme
  appearance: Appearance
  page: number
  systemDark: boolean
  animations: boolean
  flip: boolean
  y: number
  mac: boolean
}

// The Library brush aligns the outside edge of a 382 × 534 panel with
// the whole Space card. Both rectangles are in global screen points.
// Stay on this display, even if the browser itself straddles two.
export function themePanelFrame(work: Box, right: number, cardWidth: number, y: number) {
  const width = 382
  const height = 534
  if (
    work.width < width ||
    work.height < height ||
    ![right, cardWidth, y].every(Number.isFinite) ||
    cardWidth < 1
  )
    return
  const fit = (value: number, start: number, end: number) =>
    Math.min(end, Math.max(start, Math.round(value)))
  const rightLimit = work.x + work.width - width
  const opposite = right - cardWidth - width
  const flip = right > rightLimit && (opposite >= work.x || right - rightLimit > work.x - opposite)
  const x = fit(flip ? opposite : right, work.x, rightLimit)
  const top = fit(y - 266, work.y, work.y + work.height - height)
  return { frame: { x, y: top, width, height }, flip, pivot: y - top }
}
