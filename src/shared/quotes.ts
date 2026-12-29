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

// Executed only in Chromium's isolated world. Keep this function self-
// contained so its serialized function body never needs access to the app.
export function quoteSelection() {
  const selection = document.getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return ''
  const fields = 'input,textarea,select,[contenteditable]:not([contenteditable="false"]),[role=textbox]'
  const editable = (node: Node | null) => {
    const el = node instanceof Element ? node : node?.parentElement
    return el?.closest(fields)
  }
  if (
    editable(document.activeElement) ||
    editable(selection.anchorNode) ||
    editable(selection.focusNode)
  )
    return ''
  const range = selection.getRangeAt(0)
  const container = range.commonAncestorContainer
  if (container instanceof Element) {
    for (const field of container.querySelectorAll(fields)) {
      if (range.intersectsNode(field)) return ''
    }
  }
  return selection.toString().trim().slice(0, 8000)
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
