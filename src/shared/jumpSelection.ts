// Executed in the page's isolated world. Keep helpers local so a frame
// can use its own DOM constructors and the live Range never leaves it.
export function jumpToSelection(range: Range | undefined, doc: Document, frames: HTMLElement[] = []) {
  const source = doc.defaultView
  if (!source) return
  let field = doc.activeElement
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement
  const nearest = { block: 'nearest', inline: 'nearest', behavior: 'instant' } as const
  if (field instanceof source.HTMLInputElement || field instanceof source.HTMLTextAreaElement) {
    field.scrollIntoView(nearest)
    return
  }
  if (!range) return
  const container = range.startContainer
  const target = container instanceof source.Element ? container : container.parentElement
  if (!target) return
  if (!range.getClientRects().length) {
    target.scrollIntoView(nearest)
    return
  }

  type Line = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>
  // Leave either axis alone if the target already fits on that axis.
  const shift = (start: number, length: number, origin: number, size: number) => {
    const offset = start - origin
    const span = length > size ? 0 : length
    return offset >= 0 && offset + span <= size ? 0 : offset + (span - size) / 2
  }
  // The client area starts inside the border and any left-hand scrollbar.
  const box = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    const sx = r.width / el.offsetWidth,
      sy = r.height / el.offsetHeight
    return { sx, sy, left: r.left + el.clientLeft * sx, top: r.top + el.clientTop * sy }
  }
  const reveal = (start: Element, measure: () => Line | undefined) => {
    const owner = start.ownerDocument
    const view = owner.defaultView
    if (!view) return
    let element: Element | null = start
    // Scroll inside out. Measure again after each move because the
    // scroll can clamp at its limit or snap to a nearer stop.
    while (element && element !== owner.scrollingElement) {
      if (
        element instanceof view.HTMLElement &&
        element.offsetWidth &&
        element.offsetHeight &&
        (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth)
      ) {
        const rect = measure()
        if (!rect) return
        const b = box(element)
        if (b.sx && b.sy) {
          const left = shift(rect.left, rect.width, b.left, element.clientWidth * b.sx) / b.sx
          const top = shift(rect.top, rect.height, b.top, element.clientHeight * b.sy) / b.sy
          if (left || top) element.scrollBy({ left, top, behavior: 'instant' })
        }
      }
      const root = element.getRootNode()
      element =
        element.assignedSlot ??
        element.parentElement ??
        (root instanceof view.ShadowRoot ? root.host : null)
    }
    const rect = measure()
    if (!rect) return
    const port = view.visualViewport
    const left = shift(rect.left, rect.width, port?.offsetLeft ?? 0, port?.width ?? view.innerWidth)
    const top = shift(rect.top, rect.height, port?.offsetTop ?? 0, port?.height ?? view.innerHeight)
    if (left || top) view.scrollBy({ left, top, behavior: 'instant' })
    return measure()
  }

  let line = reveal(target, () => range.getClientRects()[0])
  // A frame may be much taller than its parent. Follow the selected
  // line through its content area instead of aligning the whole frame.
  for (let i = frames.length - 1; i >= 0; i--) {
    const frame = frames[i],
      child = line
    if (!child || !frame.offsetWidth || !frame.offsetHeight) return
    const css = frame.ownerDocument.defaultView!.getComputedStyle(frame)
    const x = child.left + parseFloat(css.paddingLeft),
      y = child.top + parseFloat(css.paddingTop)
    line = reveal(frame, () => {
      const b = box(frame)
      return {
        left: b.left + x * b.sx,
        top: b.top + y * b.sy,
        width: child.width * b.sx,
        height: child.height * b.sy,
      }
    })
  }
}
