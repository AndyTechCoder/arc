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
  const rect = el.getBoundingClientRect()
  const dx = rect.width / el.offsetWidth / view.width
  const dy = rect.height / el.offsetHeight / view.height
  return {
    x: (rect.x - view.x) / view.width + el.clientLeft * dx,
    y: (rect.y - view.y) / view.height + el.clientTop * dy,
    width: el.clientWidth * dx,
    height: el.clientHeight * dy,
  }
}

export async function menuFrame(
  guest: WebContents,
  frame: WebFrameMain,
  params: ContextMenuParams,
  bounds: Box,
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
      const code = `(${frameRect.toString()})(${JSON.stringify(p)},(${documentViewport.toString()})())`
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
    outer = projectBox(outer, box)
    clip = intersection(clip, outer)
    point = { x: (point.x - box.x) / box.width, y: (point.y - box.y) / box.height }
  }
  return {
    point,
    mediaBox(raw: unknown) {
      const media = intersection(clip, projectBox(outer, checked(raw, point)))
      if (media.width <= 0 || media.height <= 0) throw Error('No visible media')
      return media
    },
  }
}
