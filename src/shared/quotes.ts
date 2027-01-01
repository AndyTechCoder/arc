import { cleanURL, webURL } from './urls'

const excluded = [
  'mail.google.com',
  'slack.com',
  'notion.so',
  'app.notion.com',
  'notion.site',
  'youtube.com',
  'youtu.be',
  'confluence.com',
]
export function permitsQuote(address: string) {
  const url = webURL(address)
  if (!url || url.username || url.password) return false
  const host = url.hostname.replace(/\.$/, '')
  return (
    !excluded.some((h) => host === h || host.endsWith('.' + h)) &&
    !(host.endsWith('.atlassian.net') && /^\/wiki(?:\/|$)/.test(url.pathname)) &&
    !host.startsWith('confluence.')
  )
}

export function quoteURL(address: string, quote: string) {
  if (!permitsQuote(address)) return
  const target = new URL(cleanURL(address))
  const value = quote.trim().replace(/\s+/gu, ' ').toWellFormed()
  if (!value) return
  const escape = (s: string) => encodeURIComponent(s).replaceAll('-', '%2D')
  let fragment = escape(value)
  // The start and end syntax works across block boundaries, and avoids
  // very long URLs when a selection spans several paragraphs.
  if (quote.trim().includes('\n') || fragment.length > 1100) {
    const blocks = quote
      .trim()
      .toWellFormed()
      .split(/\n+/)
      .map((t) => t.trim().replace(/\s+/gu, ' '))
      .filter(Boolean)
    const start = blocks[0].split(' ')
    const end = blocks[blocks.length - 1].split(' ')
    const count = blocks.length > 1 ? 9 : Math.min(Math.floor(start.length / 2), 12)
    if (count > 0)
      fragment = escape(start.slice(0, count).join(' ')) + ',' + escape(end.slice(-count).join(' '))
  }
  if (fragment.length > 5000) return
  target.hash = target.hash.split(':~:')[0] + ':~:text=' + fragment
  return target.href
}

// Chromium can expose a mouse selection inside a web component as a
// caret before its host. Follow just that boundary into open roots.
// Keep both functions self-contained for the guest's isolated world.
export function pageSelection(doc: Document = document) {
  const view = doc.defaultView
  if (!view) return
  let selection = doc.getSelection()
  let root: ShadowRoot | undefined
  while (selection?.rangeCount) {
    const range = selection.getRangeAt(0)
    if (root && range.startContainer.getRootNode() !== root) return
    if (!range.collapsed) return range
    const host = range.startContainer.childNodes[range.startOffset]
    if (!(host instanceof view.Element) || !host.shadowRoot) return
    root = host.shadowRoot
    // Blink's per-root selection preserves the real endpoints and
    // does not expose a range in a closed root to its parent.
    selection = (root as ShadowRoot & { getSelection?(): Selection | null }).getSelection?.() ?? null
  }
  return undefined
}

export function quoteSelection(range: Range | undefined, doc: Document = document) {
  const view = doc.defaultView
  if (!view) return ''
  if (!range) return ''
  const fields = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role=textbox]'
  const editable = (node: Node | null) => {
    while (node) {
      if (node instanceof view.ShadowRoot && node.mode !== 'open') return true
      if (node instanceof view.Element && node.matches(fields)) return true
      const slot = node instanceof view.Element || node instanceof view.Text ? node.assignedSlot : null
      node = slot ?? (node instanceof view.ShadowRoot ? node.host : node.parentNode)
    }
    return false
  }
  let field = doc.activeElement
  while (field?.shadowRoot?.activeElement) field = field.shadowRoot.activeElement
  if (field instanceof view.HTMLIFrameElement || field instanceof view.HTMLFrameElement) return ''
  if (editable(field) || editable(range.startContainer) || editable(range.endContainer)) return ''
  const container = range.commonAncestorContainer
  if (container instanceof view.Element || container instanceof view.ShadowRoot) {
    for (const field of container.querySelectorAll(fields)) {
      if (range.intersectsNode(field)) return ''
    }
  }
  return doc.getSelection()?.toString().trim().slice(0, 8000) ?? ''
}

export function quoteHTML(text: string, title: string, url: string) {
  const escape = (v: string) =>
    v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
  return (
    '<blockquote cite="' +
    escape(url) +
    '">' +
    escape(text).replaceAll('\n', '<br>') +
    '</blockquote><a href="' +
    escape(url) +
    '">' +
    escape(title) +
    '</a>'
  )
}
