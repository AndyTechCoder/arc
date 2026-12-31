// The switch can be open before the first tab exists. The native menu
// and the renderer should both address the review, never a page behind it.
export function isSwitchFind(id?: string) {
  return id === 'find' || id === 'findNext' || id === 'findPrev' || id === 'findSelection'
}

export function switchFind(id = 'find') {
  const body = document.querySelector('.arc-switch > .switch-body')
  if (!body) return
  // The download, local document and Note pickers already know how to
  // search every page of their list. Prefer their filter when available.
  const list = body.closest(
    '.switch-downloads,.switch-documents,.switch-note-import,.switch-words,.switch-easels',
  )
  const field = list?.querySelector<HTMLInputElement>('.switch-body input[type="search"]:enabled')
  if (field && field.checkVisibility({ visibilityProperty: true })) {
    field.focus()
    field.select()
    return
  }
  body.dispatchEvent(new CustomEvent('arc:switch-find', { detail: id }))
}

type Row = { node: Text; offsets: number[]; first: number }
export type SearchResults = { rows: Row[]; count: number; length: number }

function textRange(node: Text, start: number, length: number) {
  const match = new Range()
  match.setStart(node, start)
  match.setEnd(node, start + length)
  return match
}

// Read only rendered text on this step. Do not query underlying tabs,
// inputs, hidden disclosures or the source browser's files.
export function findSwitchText(body: HTMLElement, term: string): SearchResults {
  const result: SearchResults = { rows: [], count: 0, length: term.length }
  if (!term) return result
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  const literal = term.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(literal, 'giu')
  const hits = new Highlight()
  for (let next = walker.nextNode(); next; next = walker.nextNode()) {
    const node = next as Text
    const parent = node.parentElement
    if (!parent || !node.length || parent.closest('select,textarea,[hidden],[aria-hidden="true"]'))
      continue
    pattern.lastIndex = 0
    let hit = pattern.exec(node.data)
    if (!hit || !parent.checkVisibility({ visibilityProperty: true })) continue
    const row: Row = { node, offsets: [], first: result.count }
    // Avoid pinning a live range for every character of a long review.
    while (hit) {
      if (result.count < 1500) hits.add(textRange(node, hit.index, term.length))
      row.offsets.push(hit.index)
      result.count++
      hit = pattern.exec(node.data)
    }
    result.rows.push(row)
  }
  CSS.highlights.set('switch-results', hits)
  return result
}

export function showSwitchMatch(
  body: HTMLElement,
  results: SearchResults,
  index: number,
  scroll: boolean,
) {
  const row = results.rows.findLast((part) => part.first <= index)
  const position = row?.offsets[index - (row?.first ?? 0)]
  CSS.highlights.delete('switch-current')
  if (
    !row ||
    position === undefined ||
    !body.contains(row.node) ||
    position + results.length > row.node.length
  )
    return
  const range = textRange(row.node, position, results.length)
  const cursor = new Highlight(range)
  cursor.priority = 1
  CSS.highlights.set('switch-current', cursor)
  if (scroll) {
    const viewport = body.getBoundingClientRect()
    const hit = range.getBoundingClientRect()
    if (hit.top < viewport.top + 16 || hit.bottom > viewport.bottom - 16)
      body.scrollTop += hit.top + hit.height / 2 - viewport.top - viewport.height / 2
  }
  return row.node
}

export function clearSwitchHighlights() {
  CSS.highlights.delete('switch-current')
  CSS.highlights.delete('switch-results')
}

export function switchControl(node: Text) {
  const parent = node.parentElement
  const control =
    parent?.closest<HTMLElement>('button,summary,a[href]') ?? parent?.closest('label')?.control
  return control && !control.matches(':disabled') ? control : undefined
}
