import type { ContextMenuParams, WebContents, WebFrameMain } from 'electron'
import { documentViewport } from '../shared/pageViewport'
import type { Box, Point } from '../shared/capture'

const unit: Box = { x: 0, y: 0, width: 1, height: 1 }

// Project viewport fractions across the content box of an embedding frame.
// A border, CSS scale or partially scrolled frame changes the mapping.
function projectBox(outer: Box, inner: Box): Box {
  return {
    x: outer.x + inner.x * outer.width,
    y: outer.y + inner.y * outer.height,
    width: outer.width * inner.width,
    height: outer.height * inner.height,
  }
}

function inside(point: Point, box: Box) {
  return (
    box.x <= point.x && point.x < box.x + box.width && box.y <= point.y && point.y < box.y + box.height
  )
}

function intersection(a: Box, b: Box): Box {
  const x = Math.max(a.x, b.x),
    y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.min(a.x + a.width, b.x + b.width) - x,
    height: Math.min(a.y + a.height, b.y + b.height) - y,
  }
}

// Only geometric data may leave the child. In particular, never accept
// executable content or image bytes supplied by a subframe's main world.
function checked(value: unknown, point: Point) {
  if (!value || typeof value !== 'object') throw Error('No frame')
  const { x, y, width, height } = value as Box
  const box = { x, y, width, height }
  if (!Object.values(box).every(Number.isFinite) || !inside(point, box) || width > 1e5 || height > 1e5)
    throw Error('Invalid frame geometry')
  return box
}

// Serialized separately into each ancestor. Do not traverse contentDocument
// or grant a child permission to read its parent.
function frameRect(point: Point, view: Box) {
  const x = view.x + point.x * view.width,
    y = view.y + point.y * view.height
  let el = document.elementFromPoint(x, y)
  while (el?.shadowRoot) {
    const child = el.shadowRoot.elementFromPoint(x, y)
    if (!child || el === child) break
    el = child
  }
  if (!(el instanceof HTMLIFrameElement || el instanceof HTMLFrameElement)) return
  // clientWidth and offsetWidth round independently. After page zoom a
  // 4px border can be 3.63636 CSS pixels, and the next frame's innerWidth
  // may round the content box in the opposite direction. Keep the layout
  // size alongside the transformed rectangle for the next projection.
  const rect = el.getBoundingClientRect()
  const style = getComputedStyle(el)
  const inset = (border: string, padding: string) => parseFloat(border) + parseFloat(padding)
  const left = inset(style.borderLeftWidth, style.paddingLeft)
  const top = inset(style.borderTopWidth, style.paddingTop)
  const edgesX = left + inset(style.borderRightWidth, style.paddingRight)
  const edgesY = top + inset(style.borderBottomWidth, style.paddingBottom)
  const borderBox = style.boxSizing === 'border-box'
  const contentWidth = parseFloat(style.width) - (borderBox ? edgesX : 0)
  const contentHeight = parseFloat(style.height) - (borderBox ? edgesY : 0)
  const dx = rect.width / (contentWidth + edgesX) / view.width
  const dy = rect.height / (contentHeight + edgesY) / view.height
  return {
    x: (rect.x - view.x) / view.width + left * dx,
    y: (rect.y - view.y) / view.height + top * dy,
    width: contentWidth * dx,
    height: contentHeight * dy,
    contentWidth,
    contentHeight,
  }
}

export async function menuFrame(
  guest: WebContents,
  frame: WebFrameMain,
  params: ContextMenuParams,
  bounds: Box,
  layout: Pick<Box, 'width' | 'height'>,
) {
  const top = guest.mainFrame
  const parents: WebFrameMain[] = []
  for (let current = frame; current !== top;) {
    const parent = current.parent
    if (!parent || parent.detached) throw Error('Detached frame')
    parents.unshift(parent)
    current = parent
  }
  const alternatives = [
    { x: params.x / bounds.width, y: params.y / bounds.height },
    { x: (params.x - bounds.x) / bounds.width, y: (params.y - bounds.y) / bounds.height },
  ]
  let point = alternatives[0],
    outer = unit,
    clip = unit
  for (const ancestor of parents) {
    const rect = async (p: Point) => {
      const code = `(${frameRect.toString()})(${JSON.stringify(p)},(${documentViewport.toString()})(${JSON.stringify(layout)}))`
      return ancestor === top
        ? guest.executeJavaScriptInIsolatedWorld(218, [{ code }])
        : ancestor.executeJavaScript(code)
    }
    let raw = await rect(point)
    if (!raw && ancestor === top) {
      point = alternatives[1]
      raw = await rect(point)
    }
    const box = checked(raw, point)
    const { contentWidth, contentHeight } = raw
    if (![contentWidth, contentHeight].every((v) => Number.isFinite(v) && v > 0 && v <= 1e7))
      throw Error('Invalid frame size')
    layout = { width: contentWidth, height: contentHeight }
    outer = projectBox(outer, box)
    clip = intersection(clip, outer)
    point = { x: (point.x - box.x) / box.width, y: (point.y - box.y) / box.height }
  }
  return {
    point,
    layout,
    mediaBox(raw: unknown) {
      const media = intersection(clip, projectBox(outer, checked(raw, point)))
      if (media.width <= 0 || media.height <= 0) throw Error('No visible media')
      return media
    },
  }
}
