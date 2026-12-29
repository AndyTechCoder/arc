import type { Tint } from '../shared/boost'
import { darkCanvas } from './canvasAppearance'
import { naturalPaint, paintSelectors, tintRules } from './tintColors'

// Group elements by their natural paint. Moving the two handles only
// recompiles the palette. The page keeps its classes and inline styles.
const key = 'data-arc-color-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(16)
export function tintDocument(
  owner: Document,
  view: Window & typeof globalThis,
  request: (checkFrames: boolean) => void,
) {
  const events = new AbortController()
  const painted = new Set<Element>()
  const visible = new Set<Element>()
  let persistent: Element[] = []
  let watched = new Set<Element>()
  let scopes = new Set<Document | ShadowRoot>()
  let sheet: CSSStyleSheet | undefined
  let palette: Tint | undefined
  let natural = ''
  let active = ''
  let needsTree = true
  let needsStyles = true
  let observer: MutationObserver | undefined
  let intersections: IntersectionObserver | undefined

  function release(scope: Document | ShadowRoot) {
    if (sheet && scope.adoptedStyleSheets.includes(sheet)) {
      scope.adoptedStyleSheets = scope.adoptedStyleSheets.filter((s) => s !== sheet)
    }
  }

  function clear() {
    events.abort()
    observer?.disconnect()
    intersections?.disconnect()
    for (const scope of scopes) release(scope)
    scopes.clear()
    for (const el of painted) el.removeAttribute(key)
    painted.clear()
    watched.clear()
    visible.clear()
    persistent = []
    sheet = undefined
    natural = active = ''
  }

  function enqueue(tree = false, styles = true) {
    needsTree ||= tree
    needsStyles ||= styles
    request(tree)
  }

  function collect() {
    const nodes: Element[] = []
    const roots = new Set<Document | ShadowRoot>([owner])
    // Iterating this Set includes open components nested in earlier roots.
    for (const root of roots) {
      const tree = owner.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
        acceptNode(node) {
          const element = node as Element
          if (element instanceof view.SVGElement) {
            // Inline figures paint directly on the page. Leave independent
            // images and definition trees (especially luminance masks) alone.
            if (element.parentNode === owner) return NodeFilter.FILTER_REJECT
            const tag = element.localName
            if (/^(a|g|switch|foreignObject)$/.test(tag)) return NodeFilter.FILTER_SKIP
            return /^(svg|use|path|rect|circle|ellipse|line|polygon|polyline|text|tspan|textPath)$/.test(
              tag,
            )
              ? NodeFilter.FILTER_ACCEPT
              : NodeFilter.FILTER_REJECT
          }
          return /^(HEAD|SCRIPT|STYLE|NOSCRIPT|LINK|IMG|VIDEO|AUDIO|CANVAS|PICTURE|IFRAME|OBJECT)$/.test(
            element.tagName,
          )
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_ACCEPT
        },
      })
      for (let el = tree.nextNode() as Element | null; el; el = tree.nextNode() as Element | null) {
        nodes.push(el)
        if (el.shadowRoot) roots.add(el.shadowRoot)
      }
    }

    observer ??= new MutationObserver((records) => {
      let styles = false
      for (const change of records) {
        if (change.type === 'childList') return enqueue(true)
        if (change.attributeName !== key) styles = true
      }
      if (styles) enqueue()
    })
    observer.disconnect()
    for (const root of scopes) if (!roots.has(root)) release(root)
    scopes = roots
    for (const root of scopes)
      observer.observe(root, { childList: true, subtree: true, attributes: true })

    // Keep ordinary pages and the start of a feed painted immediately.
    // Let the compositor tell us which remaining cards are near the viewport,
    // including scrollable containers and content far down a document.
    const split = nodes.length > 1600 ? 384 : nodes.length
    persistent = nodes.slice(0, split)
    const next = new Set(nodes.slice(split))
    for (const el of watched)
      if (!next.has(el)) {
        intersections?.unobserve(el)
        visible.delete(el)
      }
    if (next.size) {
      intersections ??= new view.IntersectionObserver(
        (entries) => {
          let changed = false
          for (const { target, isIntersecting } of entries) {
            if (!watched.has(target) || visible.has(target) === isIntersecting) continue
            if (isIntersecting) visible.add(target)
            else visible.delete(target)
            changed = true
          }
          if (changed) enqueue()
        },
        { rootMargin: '100% 50%', scrollMargin: '100% 50%' },
      )
      for (const el of next) if (!watched.has(el)) intersections.observe(el)
    }
    watched = next
  }

  function readPaint() {
    const root = owner.documentElement
    if (!root) return ''
    const body = view.getComputedStyle(owner.body ?? root)
    const opaque = body.backgroundColor !== 'rgba(0, 0, 0, 0)' || body.backgroundImage !== 'none'
    // An embedded document can be transparent over its parent. Only apply
    // a replacement for the browser's opaque top-level canvas.
    const canvas =
      owner !== document || opaque ? undefined : darkCanvas() ? 'rgb(18, 18, 18)' : 'rgb(255, 255, 255)'
    const rows = new Map<Element, string>()
    const groups = new Map<string, string>()
    const read = (el: Element) => {
      if (!el.isConnected) return
      const style = naturalPaint(el, el === root ? canvas : undefined)
      if (!style) return
      let id = groups.get(style)
      if (id === undefined) {
        id = String(groups.size)
        groups.set(style, id)
      }
      rows.set(el, id)
    }
    persistent.forEach(read)
    visible.forEach(read)
    // Finish every style read before changing the DOM. Keep the same
    // attribute when the page repaints but its grouping hasn't changed.
    for (const el of painted) {
      if (!rows.has(el)) {
        el.removeAttribute(key)
        painted.delete(el)
      }
    }
    for (const [el, id] of rows) {
      if (el.getAttribute(key) !== id) el.setAttribute(key, id)
      painted.add(el)
    }
    const css: string[] = []
    for (const [declarations, id] of groups) {
      const selector = '[' + key + '="' + id + '"]'
      const parts = declarations.split('\n')
      for (const [i, pseudo] of paintSelectors.entries()) {
        if (parts[i]) css.push(selector + pseudo + '{' + parts[i] + '}')
      }
    }
    return css.join('\n')
  }

  function draw(next: Tint) {
    if (palette === next && !needsStyles && !needsTree) return
    palette = next
    if (needsTree) collect()
    sheet ??= new view.CSSStyleSheet()
    try {
      if (needsStyles) {
        sheet.disabled = true
        natural = readPaint()
      }
      needsTree = needsStyles = false
      const css = tintRules(natural, palette)
      if (active !== css) {
        sheet.replaceSync(css)
        active = css
      }
      for (const scope of scopes) {
        if (!scope.adoptedStyleSheets.includes(sheet)) {
          scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet]
        }
      }
    } finally {
      sheet.disabled = false
    }
  }

  function refresh() {
    enqueue()
  }
  for (const event of [
    'focusin',
    'focusout',
    'pointerover',
    'pointerout',
    'pointerdown',
    'pointerup',
    'change',
    'toggle',
    'resize',
    'pageshow',
    'load',
  ]) {
    view.addEventListener(event, refresh, { passive: true, capture: true, signal: events.signal })
  }
  // Resource load events do not propagate to Window. Listen on the
  // document so replacing an iframe can retire its old stylesheet.
  owner.addEventListener(
    'load',
    (e) => {
      const target = e.target
      if (
        target === owner ||
        (target instanceof view.Element && ['link', 'iframe', 'frame'].includes(target.localName))
      )
        enqueue(true)
    },
    { capture: true, signal: events.signal },
  )
  return { draw, refresh, clear }
}
