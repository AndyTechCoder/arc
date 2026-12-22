import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { ink, shadeColor } from '../../shared/easel'
import { paragraphs, replaceText, toggleMark, type Mark } from '../../shared/easelText'
import type { EaselObject, EaselPalette } from '../../shared/types'
import { richMetrics } from './richText'

type Cursor = [number, number]
function caret(box: HTMLElement): Cursor {
  const selection = window.getSelection()
  if (!selection || !box.contains(selection.anchorNode) || !box.contains(selection.focusNode))
    return [0, 0]
  const count = (node: Node, offset: number) => {
    const range = document.createRange()
    range.selectNodeContents(box)
    range.setEnd(node, offset)
    return range.toString().length
  }
  return [
    count(selection.anchorNode!, selection.anchorOffset),
    count(selection.focusNode!, selection.focusOffset),
  ]
}
function restore(box: HTMLElement, offsets: Cursor) {
  function position(n: number): [Node, number] {
    const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    let target: Node = box
    let i = 0
    while (walk.nextNode()) {
      target = walk.currentNode
      const value = target.nodeValue ?? ''
      i = value.length
      if (n < i || (n === i && !value.endsWith('\n'))) return [target, n]
      n -= i
    }
    return [target, i]
  }
  const [a, start] = position(offsets[0])
  const [b, end] = position(offsets[1])
  window.getSelection()?.setBaseAndExtent(a, start, b, end)
}

// Keep all source characters (including paragraph separators) as literal
// text nodes so ranges use the same offsets in AppKit, Chromium and JSON.
// Imported content is never interpreted as markup or executable links.
function paint(box: HTMLDivElement, item: EaselObject, link: string) {
  const rows = paragraphs(item.text ?? '', item.formats ?? [])
  const display = document.createDocumentFragment()
  rows.forEach((p, i) => {
    const line = document.createElement('div')
    const { font, margin, indent, points, line: leading } = richMetrics(item, p)
    Object.assign(line.style, {
      font: font(),
      lineHeight: leading + 'px',
      minHeight: points * 1.4 + 'px',
      marginTop: margin + 'px',
      marginLeft: indent + 'px',
    })
    if (p.marker) line.dataset.marker = p.marker
    for (const run of p.runs) {
      const span = document.createElement('span')
      span.style.font = font(run)
      span.style.lineHeight = 'inherit'
      span.style.textDecoration = [
        run.underline || run.url ? 'underline' : '',
        run.strikethrough ? 'line-through' : '',
      ]
        .join(' ')
        .trim()
      if (run.url) {
        span.style.color = link
        span.title = run.url
      }
      span.textContent = run.text
      line.append(span)
    }
    if (i < rows.length - 1) line.append('\n')
    if (!line.childNodes.length) line.append(document.createTextNode(''), document.createElement('br'))
    display.append(line)
  })
  box.replaceChildren(display)
}

function initialWord(root: HTMLElement, point: { x: number; y: number }): Cursor | undefined {
  const pos = document.caretPositionFromPoint(point.x, point.y)
  if (!pos || !root.contains(pos.offsetNode)) return
  const node = pos.offsetNode
  const text = node.textContent ?? ''
  if (node.nodeType !== Node.TEXT_NODE || !text.length) return
  const range = document.createRange()
  range.selectNodeContents(root)
  range.setEnd(node, 0)
  const base = range.toString().length
  const segment = new Intl.Segmenter(undefined, { granularity: 'word' })
    .segment(text)
    .containing(Math.min(pos.offset, text.length - 1))
  if (!segment?.isWordLike) return [base + pos.offset, base + pos.offset]
  return [base + segment.index, base + segment.index + segment.segment.length]
}

type Props = {
  item: EaselObject
  style: CSSProperties
  palette?: EaselPalette
  dark: boolean
  change: (item: EaselObject) => void
  end: () => void
  leave: () => void
  undo: (redo: boolean) => void
  point?: { x: number; y: number }
}
export function RichEditor({ item, style, palette, dark, change, end, leave, undo, point }: Props) {
  const origin = useRef(point)
  const box = useRef<HTMLDivElement>(null)
  const target = useRef<Cursor | undefined>([0, 0])
  const composing = useRef(false)
  const link = shadeColor('darkBlue', palette, dark)
  useLayoutEffect(() => {
    const root = box.current!
    if (composing.current) return
    let offsets = target.current ?? caret(root)
    paint(root, item, link)
    if (origin.current) {
      offsets = initialWord(root, origin.current) ?? offsets
      origin.current = undefined
    }
    if (target.current) root.focus({ preventScroll: true })
    if (document.activeElement === root) restore(root, offsets)
    target.current = undefined
  }, [item, link])

  const replace = (start: number, finish: number, value: string) => {
    const next = replaceText(item, start, finish, value)
    const at = finish + (next.text?.length ?? 0) - (item.text?.length ?? 0)
    target.current = [at, at]
    change(next)
  }
  const input = () => {
    if (composing.current) return
    const root = box.current!
    const now = root.textContent ?? '',
      before = item.text ?? ''
    if (now === before) return
    const [, at] = caret(root)
    // Anchor the diff at the actual caret, so typing a repeated character
    // beside an underline changes the intended end of that range.
    let a = 0,
      b = before.length,
      c = now.length
    while (c > at && b && now[c - 1] === before[b - 1]) {
      c--
      b--
    }
    while (a < Math.min(b, c) && now[a] === before[a]) a++
    replace(a, b, now.slice(a, c))
  }
  return (
    <div
      ref={box}
      role="textbox"
      aria-multiline
      aria-label="Easel text"
      className="canvas-text rich-editor"
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      style={{ ...style, padding: '8px 10px', textAlign: 'left', color: ink(item, palette, dark) }}
      onBlur={() => {
        if (composing.current) {
          composing.current = false
          input()
        }
        end()
      }}
      onCompositionStart={() => {
        composing.current = true
      }}
      onCompositionEnd={() => {
        composing.current = false
        input()
      }}
      onInput={input}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onPaste={(e) => {
        e.stopPropagation()
        e.preventDefault()
        const [a, b] = caret(e.currentTarget)
        replace(
          Math.min(a, b),
          Math.max(a, b),
          e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n'),
        )
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || composing.current) return
        const primary = e.metaKey || e.ctrlKey
        const key = e.key.toLowerCase()
        const [a, b] = caret(e.currentTarget)
        const start = Math.min(a, b),
          finish = Math.max(a, b)
        const mark: Mark | undefined =
          key === 'b'
            ? 'bold'
            : key === 'u'
              ? 'underline'
              : key === 'i'
                ? 'italic'
                : key === 'x' && e.shiftKey
                  ? 'strikethrough'
                  : undefined
        if (key === 'escape' || key === 'tab' || (key === 'enter' && primary)) leave()
        else if (primary && key === 'z') undo(e.shiftKey)
        else if (key === 'enter') replace(start, finish, '\n')
        else if (primary && !e.altKey && mark && start !== finish) {
          target.current = [a, b]
          change(toggleMark(item, mark, start, finish))
        } else if (
          !primary &&
          !e.altKey &&
          key === 'backspace' &&
          start === finish &&
          item.text?.[start - 1] === '\n'
        ) {
          replace(start - 1, start, '')
        } else if (
          !primary &&
          !e.altKey &&
          key === 'delete' &&
          start === finish &&
          item.text?.[finish] === '\n'
        ) {
          replace(finish, finish + 1, '')
        } else if (!(primary && key === 'f')) return
        e.preventDefault()
        e.stopPropagation()
      }}
    />
  )
}
