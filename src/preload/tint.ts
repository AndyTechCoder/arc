import { ipcRenderer } from 'electron'
import { tintColor, type Tint } from '../shared/boost'

// Apply a palette to text, surfaces and borders. A filter on <html> would
// also change photographs, canvas drawings, videos and embedded pages.
const key = 'data-arc-color-' + crypto.getRandomValues(new Uint32Array(1))[0].toString(16)
const painted = new Set<Element>()
let stylesheet: CSSStyleSheet | undefined
let palette: Tint | undefined
let pending = 0
let observer: MutationObserver | undefined

function clear() {
  observer?.disconnect()
  if (stylesheet) {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== stylesheet)
    stylesheet = undefined
  }
  for (const el of painted) el.removeAttribute(key)
  painted.clear()
}
function refresh() {
  if (pending || !palette) return
  pending = requestAnimationFrame(() => {
    pending = 0
    if (palette) paint(palette)
  })
}
function paint(tint: Tint) {
  clear()
  const sheet = new CSSStyleSheet()
  const groups = new Map<string, number>()
  const colors = new Map<string, string>()
  const set: (readonly [Element, number])[] = []
  const color = (value: string) => {
    const found = colors.get(value)
    if (found) return found
    const next = tintColor(value, tint)
    colors.set(value, next)
    return next
  }
  const root = document.documentElement
  if (!root) return
  const body = getComputedStyle(document.body ?? root)
  const bodyPaintsCanvas = body.backgroundColor !== 'rgba(0, 0, 0, 0)' || body.backgroundImage !== 'none'
  const tree = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode(node) {
      const element = node as Element
      if (
        /^(HEAD|SCRIPT|STYLE|NOSCRIPT|LINK|IMG|VIDEO|AUDIO|CANVAS|PICTURE|IFRAME|OBJECT|svg)$/.test(
          element.tagName,
        )
      )
        return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  // Read the natural styles before changing any element. Limit a pass on
  // extremely large documents, prioritizing the current visible region.
  const transparent = 'rgba(0, 0, 0, 0)'
  let count = 0
  for (let el: Element | null = root; el && count < 16000; el = tree.nextNode() as Element | null) {
    count++
    if (count > 2800) {
      const rect = el.getBoundingClientRect()
      if (rect.top > innerHeight * 2 || rect.bottom < -innerHeight) continue
    }
    const style = getComputedStyle(el)
    if (style.display === 'none') continue
    const rules = []
    const bg =
      style.backgroundColor === transparent && el === root && !bodyPaintsCanvas
        ? 'rgb(255, 255, 255)'
        : style.backgroundColor
    if (bg !== transparent) rules.push('background-color:' + color(bg) + '!important')
    if (style.color !== transparent) rules.push('color:' + color(style.color) + '!important')
    if (
      style.borderTopWidth !== '0px' ||
      style.borderBottomWidth !== '0px' ||
      style.borderLeftWidth !== '0px' ||
      style.borderRightWidth !== '0px'
    ) {
      const values = [
        style.borderTopColor,
        style.borderRightColor,
        style.borderBottomColor,
        style.borderLeftColor,
      ]
      rules.push('border-color:' + values.map(color).join(' ') + '!important')
    }
    if (!rules.length) continue
    const body = rules.join(';')
    if (!groups.has(body)) groups.set(body, groups.size)
    set.push([el, groups.get(body)!])
  }
  const css = Array.from(groups, ([rules, id]) => '[' + key + '="' + id + '"]{' + rules + '}').join('\n')
  sheet.replaceSync(css)
  for (const [element, id] of set) {
    element.setAttribute(key, String(id))
    painted.add(element)
  }
  stylesheet = sheet
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  observer ??= new MutationObserver(refresh)
  observer.observe(root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style', 'aria-selected', 'data-theme'],
  })
}
for (const event of ['focusin', 'focusout', 'pointerover', 'pointerout', 'resize'])
  window.addEventListener(event, refresh, { passive: true })
window.addEventListener(
  'scroll',
  () => {
    if (painted.size >= 2800) refresh()
  },
  { passive: true },
)
ipcRenderer.on('tint', (_event, value: Tint | undefined) => {
  palette = value
  if (value) refresh()
  else clear()
})
