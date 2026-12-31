import { spring } from './spring'

// The card and owner travel in opposite directions on different springs.
// The image of the clicked link only starts to return 78.75 ms into close.
const open = spring(0.245, 0.865)
const close = spring(0.225, 0.895)
const fadeOut = spring(0.245 * 0.5, 0.95)
const fadeIn = spring(0.225 * 0.65, 0.95)
const clamp = (value: number) => Math.max(0, Math.min(1, value))

export function peekProgress(ms: number, closing: boolean) {
  const card = (closing ? close : open)(ms)[0]
  const backdrop = (closing ? open : close)(ms)[0]
  const image = closing ? fadeIn(ms - 225 * 0.35)[0] : 1 - fadeOut(ms)[0]
  const tools = closing ? 1 - ms / 50 : (ms - 60) / 70
  return { card, backdrop, image: clamp(image), tools: clamp(tools) }
}

type Box = { x: number; y: number; width: number; height: number }

// The site may already be zoomed. Snap both ends of each axis on the
// display grid, so a Retina half-point survives the trip through Peek.
export function peekLink(
  link: Box,
  zoom: number,
  scale: number,
  viewport: { width: number; height: number },
): Box | undefined {
  const edge = (v: number) => Math.round(v * zoom * scale) / scale
  const x = Math.max(0, edge(link.x))
  const y = Math.max(0, edge(link.y))
  const width = Math.min(viewport.width, edge(link.x + link.width)) - x
  const height = Math.min(viewport.height, edge(link.y + link.height)) - y
  return width > 1 && height > 1 ? { x, y, width, height } : undefined
}

// The card's center, uniform zoom and clip bounds move on the same spring.
// Scale the changing bounds *after* interpolating them. For a wide link the
// visible height initially trails the width, even though neither is delayed.
export function peekAperture(link: Box, card: Box, value: number): Box {
  const mix = (a: number, b: number) => a + (b - a) * value
  const initial = Math.max(link.width / card.width, link.height / card.height)
  const scale = mix(initial, 1)
  const width = Math.max(1, scale * mix(link.width / initial, card.width))
  const height = Math.max(1, scale * mix(link.height / initial, card.height))
  return {
    x: mix(link.x + link.width / 2, card.x + card.width / 2) - width / 2,
    y: mix(link.y + link.height / 2, card.y + card.height / 2) - height / 2,
    width,
    height,
  }
}

// Denser near the start, where acceleration is greatest. The last visible
// part of a close is the source link, so release the page sooner on return.
function keyframes(closing: boolean) {
  const duration = closing ? 260 : 410
  const frames = []
  for (let ms = 0; ms < duration; ms += ms < 70 ? 2 : ms < 160 ? 4 : 8) {
    frames.push({ offset: ms / duration, ...peekProgress(ms, closing) })
  }
  frames.push({ offset: 1, card: 1, backdrop: 1, image: closing ? 1 : 0, tools: closing ? 0 : 1 })
  return { duration, frames }
}

export const peekOpen = keyframes(false)
export const peekClose = keyframes(true)
