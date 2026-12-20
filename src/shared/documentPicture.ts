import type { Rectangle } from 'electron'

export interface DocumentPicture {
  width: number
  height: number
  back: boolean
  initial: boolean
}
export const headerHeight = 32
export function validDocumentPicture(v: DocumentPicture) {
  return (
    !!v &&
    typeof v.back === 'boolean' &&
    typeof v.initial === 'boolean' &&
    [v.width, v.height].every((n) => Number.isFinite(n) && n >= 0) &&
    !!v.width === !!v.height
  )
}

export function documentFrame(area: Rectangle, request: DocumentPicture, last?: Rectangle) {
  const prior = request.initial ? undefined : last
  const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(v)))
  const minWidth = Math.min(228, area.width)
  const minHeight = Math.min(104 + headerHeight, area.height)
  const maxWidth = Math.max(minWidth, Math.floor(area.width * 0.8))
  const maxHeight = Math.max(minHeight, Math.floor(area.height * 0.8))
  const width = clamp(prior?.width ?? (request.width || 384), minWidth, maxWidth)
  const height = clamp(prior?.height ?? (request.height || 240) + headerHeight, minHeight, maxHeight)
  const right = area.x + area.width - width
  const bottom = area.y + area.height - height
  const x = clamp(prior?.x ?? right - 10, area.x, right)
  const y = clamp(prior?.y ?? bottom - 10, area.y, bottom)
  return { x, y, width, height, minWidth, minHeight, maxWidth, maxHeight }
}
