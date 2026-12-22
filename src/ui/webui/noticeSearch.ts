// Limit Find to the current document. Searching the host WebContents
// would also match the sidebar and the contents of every other pane.
export function noticeFrame(id: string) {
  return document.querySelector<HTMLIFrameElement>('iframe[data-notices="' + CSS.escape(id) + '"]')
}

type Occurrences = { text: Text; start: number; offsets: number[] }
type Results = { query: string; matches: number; rows: Occurrences[]; selected: number }
const results = new WeakMap<Document, Results>()

export function clearNoticeSearch(doc?: Document | null) {
  if (!doc) return
  const registry = doc.defaultView?.CSS.highlights
  registry?.delete('hits')
  registry?.delete('current')
  results.delete(doc)
}

function search(doc: Document, query: string) {
  clearNoticeSearch(doc)
  const result: Results = { matches: 0, rows: [], query, selected: 0 }
  if (!doc.body || !query) return result
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const escaped = query.replace(/[.*+?^\x24{}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(escaped, 'gi')
  const hits = new Highlight()
  for (let next = walker.nextNode(); next; next = walker.nextNode()) {
    const text = next as Text
    if (!text.parentElement?.checkVisibility() || !text.length) continue
    const row: Occurrences = { text, start: result.matches, offsets: [] }
    const data = text.data
    let hit
    while ((hit = pattern.exec(data))) {
      // A one-letter query in all expanded licenses may have hundreds of
      // thousands of matches. Keep numeric offsets, not a live Range per hit.
      row.offsets.push(hit.index)
      result.matches++
      if (result.matches <= 1200) hits.add(range(text, hit.index, query.length))
    }
    if (row.offsets.length) result.rows.push(row)
  }
  doc.defaultView?.CSS.highlights.set('hits', hits)
  results.set(doc, result)
  return result
}

function range(text: Text, start: number, length: number) {
  const part = text.ownerDocument.createRange()
  part.setStart(text, start)
  part.setEnd(text, start + length)
  return part
}

export function searchNotices(doc: Document, query: string, step?: boolean) {
  const saved = results.get(doc)
  const existing = saved?.query === query && step !== undefined
  const list = existing ? saved : search(doc, query)
  const { matches } = list
  if (!matches) return { matches, current: 0 }
  if (existing) list.selected = (list.selected + (step ? 1 : -1) + matches) % matches
  else list.selected = step === false ? matches - 1 : 0
  const row = list.rows.find((row) => list.selected < row.start + row.offsets.length)!
  const active = range(row.text, row.offsets[list.selected - row.start], query.length)
  const cursor = new Highlight(active)
  cursor.priority = 1
  const view = doc.defaultView!
  view.CSS.highlights.set('current', cursor)
  const rect = active.getBoundingClientRect()
  if (rect.top < 48 || rect.bottom > view.innerHeight)
    view.scrollBy({ top: rect.top - view.innerHeight / 2, behavior: 'instant' })
  return { matches, current: list.selected + 1 }
}
