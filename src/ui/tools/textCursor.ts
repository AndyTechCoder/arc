export type Cursor = [number, number]
export function caret(box: HTMLElement): Cursor {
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
export function restore(box: HTMLElement, offsets: Cursor) {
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

export function inputChange(before: string, now: string, at: number) {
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
  return { start: a, end: b, value: now.slice(a, c) }
}
