import { tintColor, type Tint } from '../shared/boost'

// Computed colors can retain their original gamut, e.g. oklch() or
// color(display-p3 …). Ask Chromium for each distinct sRGB swatch once.
// The single pixel contains only the color token, never a page image.
let pixel: OffscreenCanvasRenderingContext2D | null | undefined
const resolved = new Map<string, string>()
function rgb(token: string) {
  if (token.startsWith('rgb')) return token
  const previous = resolved.get(token)
  if (previous) return previous
  if (pixel === undefined)
    pixel = new OffscreenCanvas(1, 1).getContext('2d', { colorSpace: 'srgb', willReadFrequently: true })
  if (!pixel || !CSS.supports('color', token)) return token
  const match = token.match(/\s*\/\s*([.\deE+-]+)(%?)\s*\)$/)
  const alpha = match ? Number(match[1]) / (match[2] ? 100 : 1) : 1
  if (!Number.isFinite(alpha) || alpha <= 0) return token
  // Keep alpha out of the bitmap. Premultiplication would round the RGB
  // components of nearly transparent paint and quantize the opacity.
  pixel.clearRect(0, 0, 1, 1)
  pixel.fillStyle = match ? token.slice(0, match.index) + ')' : token
  pixel.fillRect(0, 0, 1, 1)
  const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data
  const value = 'rgba(' + [r, g, b, alpha].join(',') + ')'
  if (resolved.size >= 1024) resolved.clear()
  resolved.set(token, value)
  return value
}

export function tintRules(styles: string, tint: Tint) {
  const colors = new Map<string, string>()
  return styles.replace(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]+\)/g, (token) => {
    let target = colors.get(token)
    if (!target) {
      target = tintColor(rgb(token), tint)
      colors.set(token, target)
    }
    return target
  })
}

const transparent = 'rgba(0, 0, 0, 0)'
// Temporarily taking the Boost sheet out of the cascade can start a
// transition back to the page's natural paint. Reading its first sample
// would tint the previously tinted color again on every focus or hover.
// Use only the destination and leave the site's animations running.
function destinations(el: Element, style: CSSStyleDeclaration, pseudo?: string) {
  if (style.transitionDuration === '0s' && style.transitionDelay === '0s') return
  const values = new Map<string, string>()
  for (const anim of el.getAnimations()) {
    if (!(anim instanceof CSSTransition) || !(anim.effect instanceof KeyframeEffect)) continue
    if ((anim.effect.pseudoElement || '') !== (pseudo || '')) continue
    const property = anim.transitionProperty
    if (property !== 'font-size' && !/(?:color|shadow)$/.test(property)) continue
    const name = property
      .replace(/^-webkit-/, 'webkit-')
      .replace(/-([a-z])/g, (_, ch: string) => ch.toUpperCase())
    const target = anim.effect.getKeyframes().at(-1)?.[name]
    if (typeof target === 'string') values.set(name, target)
  }
  return values
}
function declarations(
  el: Element,
  style: CSSStyleDeclaration,
  colors: boolean,
  scale: number,
  canvas?: string,
  pseudo?: string,
) {
  if (style.display === 'none') return ''
  const targets = destinations(el, style, pseudo)
  type PaintKey = Extract<
    keyof CSSStyleDeclaration,
    'color' | 'boxShadow' | 'textShadow' | `${string}Color`
  >
  const paint = (name: PaintKey) => targets?.get(name) ?? style[name]
  const bg = paint('backgroundColor')
  const rules: string[] = []
  const add = (prop: string, value: string) => {
    if (value && value !== 'none' && value !== transparent) rules.push(prop + ':' + value + '!important')
  }
  // The Boost sheet is disabled for the whole read. Resolve relative sizes
  // before enlarging a parent so that nested em values scale once. Keep
  // the root unchanged because rem also sizes images and page layout.
  if (scale !== 1 && el !== document.documentElement) {
    const size = parseFloat(targets?.get('fontSize') ?? style.fontSize)
    if (Number.isFinite(size)) add('font-size', size * scale + 'px')
  }
  if (!colors) return rules.join(';')
  add('background-color', bg === transparent && canvas ? canvas : bg)
  const image = style.backgroundImage
  // Only recompose gradients. Reassigning a URL, image set, or paint()
  // could start another load or change a site's drawing.
  if (
    /^(?:repeating-)?(?:radial|linear|conic)-gradient\(/.test(image) &&
    !/(?:url|image|image-set|paint|cross-fade|element)\(|[;"'{}\\]/i.test(image)
  ) {
    add('background-image', image)
  }
  add('color', paint('color'))
  if (style.webkitTextFillColor !== style.color)
    add('-webkit-text-fill-color', paint('webkitTextFillColor'))
  if (style.webkitTextStrokeWidth !== '0px')
    add('-webkit-text-stroke-color', paint('webkitTextStrokeColor'))
  add('box-shadow', paint('boxShadow'))
  add('text-shadow', paint('textShadow'))
  if (style.outlineStyle !== 'none') add('outline-color', paint('outlineColor'))
  if (style.textDecorationLine !== 'none') add('text-decoration-color', paint('textDecorationColor'))
  if (
    style.borderTopWidth !== '0px' ||
    style.borderBottomWidth !== '0px' ||
    style.borderLeftWidth !== '0px' ||
    style.borderRightWidth !== '0px'
  ) {
    add(
      'border-color',
      [
        paint('borderTopColor'),
        paint('borderRightColor'),
        paint('borderBottomColor'),
        paint('borderLeftColor'),
      ].join(' '),
    )
  }
  return rules.join(';')
}

export function naturalPaint(el: Element, colors: boolean, scale: number, canvas?: string) {
  const base = getComputedStyle(el)
  if (base.display === 'none') return ''
  const parts = [declarations(el, base, colors, scale, canvas)]
  for (const pseudo of ['::before', '::after']) {
    const style = getComputedStyle(el, pseudo)
    parts.push(
      style.content === 'none' || style.content === 'normal'
        ? ''
        : declarations(el, style, colors, scale, undefined, pseudo),
    )
  }
  return parts.some(Boolean) ? parts.join('\n') : ''
}
