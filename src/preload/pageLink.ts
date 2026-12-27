import { areaBounds } from '../shared/pageViewport'

// Links can live in an image map, in SVG artwork or inside a shadow root.
// Use the composed path. SVG exposes an animated string in place of href.
export type LinkElement = HTMLAnchorElement | HTMLAreaElement | SVGAElement

export function pageLink(node: LinkElement) {
  const vector = node instanceof SVGAElement
  const raw = vector ? node.href.animVal : node.href
  const url = raw && URL.parse(raw, node.baseURI)
  if (!url) return
  return {
    node,
    href: url.href,
    protocol: url.protocol,
    hostname: url.hostname,
    username: url.username,
    password: url.password,
    target: vector ? node.target.animVal : node.target,
    rel: node.getAttribute('rel') ?? '',
    referrerPolicy: vector ? (node.getAttribute('referrerpolicy') ?? '') : node.referrerPolicy,
  }
}

export function linkIn(event: MouseEvent, includeDownloads = false) {
  for (const node of event.composedPath()) {
    if (!(
      node instanceof HTMLAnchorElement ||
      node instanceof HTMLAreaElement ||
      node instanceof SVGAElement
    ))
      continue
    if (!includeDownloads && node.hasAttribute('download')) return
    const link = pageLink(node)
    if (link) return link
  }
  return undefined
}

// For a wrapped link use the line under the pointer. An image map can
// be shared by multiple images, so use the one which received this hit.
export function linkBounds(node: Element, x: number, y: number) {
  function hit(r: DOMRect) {
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom
  }
  if (node instanceof HTMLAreaElement) {
    const map = node.closest('map')
    const root = node.getRootNode()
    const name = map?.name || map?.id
    if (name && (root instanceof Document || root instanceof ShadowRoot)) {
      for (const image of root.querySelectorAll<HTMLImageElement>('img[usemap]')) {
        if (image.useMap !== '#' + name) continue
        const rect = image.getBoundingClientRect()
        if (!hit(rect)) continue
        const region = areaBounds(node.shape, node.coords, rect, image.offsetWidth, image.offsetHeight)
        const box =
          x >= region.x && x <= region.x + region.width && y >= region.y && y <= region.y + region.height
            ? region
            : rect
        return { box, image }
      }
    }
  }
  for (const rect of node.getClientRects()) if (hit(rect)) return { box: rect }
  return { box: node.getBoundingClientRect() }
}
