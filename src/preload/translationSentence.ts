import { allowed } from './translationDocuments'

const wrapping = 'a,em,strong,b,i,span,u,mark,small'
const paragraph = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,dt,dd,caption'

type Piece = { node: Text; raw: string; element?: Element }
export type Sentence = { block: Element; source: string; pieces: Piece[]; leadingPhrase: boolean }

// Give the model context on both sides of a link or emphasized phrase.
// Only send generated position markers. No site markup, URLs or attributes
// enter the markup parser. Leave complex layouts to ordinary text batches.
export function sentenceFor(node: Text, fresh: (node: Text) => boolean): Sentence | undefined {
  const parent = node.parentElement
  const block = parent?.matches(wrapping) ? parent.parentElement : parent
  if (!block || block.childNodes.length < 2 || block.childNodes.length > 11 || !block.matches(paragraph))
    return
  // A paragraph can start or end inside a link. Number phrases the
  // same way either way without inserting empty Text nodes on the page.
  const leadingPhrase = block.firstChild?.nodeType === Node.ELEMENT_NODE
  const pieces: Piece[] = []
  let source = ''
  for (const child of block.childNodes) {
    const index = pieces.length + (leadingPhrase ? 1 : 0)
    let element: Element | undefined
    if (index % 2) {
      if (
        child.nodeType !== Node.ELEMENT_NODE ||
        child.childNodes.length !== 1 ||
        !(child as Element).matches(wrapping)
      )
        return
      element = child as Element
    }
    const leaf = element ? child.firstChild : child
    if (leaf?.nodeType !== Node.TEXT_NODE) return
    const text = leaf as Text
    if (text.length > 1000 || !allowed(text) || !fresh(text)) return
    const raw = text.data
    if (/[<>&\r\n]/.test(raw) || (element && (!raw.trim() || raw !== raw.trim()))) return
    pieces.push({ node: text, raw, element })
    source += element ? `<b id="${index}">${raw}</b>` : raw
    if (source.length > 1000) return
  }
  return { block, source: source.trim(), pieces, leadingPhrase }
}

export function unchanged({ block, pieces }: Sentence) {
  return (
    block.isConnected &&
    block.childNodes.length === pieces.length &&
    pieces.every(
      ({ node, raw, element }, i) =>
        block.childNodes[i] === (element ?? node) &&
        (!element || (element.childNodes.length === 1 && element.firstChild === node)) &&
        node.data === raw &&
        allowed(node),
    )
  )
}

// Reject reordered, duplicated, missing or unexpected markers. Never
// parse the output as HTML or ask the page to recreate any element.
export function unpackSentence(
  pieces: readonly { raw: string }[],
  output: string,
  leadingPhrase = false,
) {
  if (pieces.length < 2) return
  const parts: string[] = []
  let start = 0
  const offset = leadingPhrase ? 1 : 0
  for (let i = 1 - offset; i < pieces.length; i += 2) {
    const open = `<b id="${i + offset}">`
    const left = output.indexOf(open, start)
    if (left < 0) return
    const right = output.indexOf('</b>', left + open.length)
    if (right < 0) return
    const phrase = output.slice(left + open.length, right)
    if (!phrase.trim()) return
    // If there is no text node outside an edge phrase, any extra
    // words there would have to vanish or become part of the link.
    if (i > 0) parts.push(output.slice(start, left))
    else if (left !== 0) return
    parts.push(phrase)
    start = right + 4
  }
  if (parts.length < pieces.length) parts.push(output.slice(start))
  else if (start !== output.length) return
  if (parts.some((value) => /[<>&]/.test(value))) return
  parts[0] = (pieces[0].raw.match(/^\s*/)?.[0] ?? '') + parts[0]
  parts[parts.length - 1] += pieces[pieces.length - 1].raw.match(/\s*$/)?.[0] ?? ''
  return parts
}
