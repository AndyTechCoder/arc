import { contextBridge } from 'electron'
import { acceptsJson, readJsonDocument, type JsonDisplay, type JsonEntry } from '../shared/jsonDocument'
import { webURL } from '../shared/urls'
import styles from '../../assets/json-formatter/style.css'
import dark from '../../assets/json-formatter/styleDark.css'

// The two color schemes and control metrics come from JSON Formatter
// (BSD-3-Clause, see assets/json-formatter/LICENSE). This renderer works on
// Chromium's text document in place. No extension, second fetch or storage.
const controls = [
  'button.e { background: transparent; padding: 0; border: 0; cursor: pointer }',
  '#optionBar button:focus-visible, .e:focus-visible, .more:focus-visible { outline: 2px solid Highlight; outline-offset: 1px }',
  '.e:focus-visible { opacity: 1 }',
  '.more { background: none; border: none; padding: 1px 0; font: inherit; color: inherit; text-decoration: underline; cursor: pointer }',
  '#jsonFormatterRaw { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere }',
  '@media print { #optionBar, .e { display:none !important } }',
].join('\n')

function element<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text?: string) {
  const item = document.createElement(tag)
  item.className = name
  if (text !== undefined) item.textContent = text
  return item
}

function value(token: string) {
  if (token[0] !== '"')
    return element('span', token === 'null' ? 'nl' : /^(true|false)$/.test(token) ? 'bl' : 'n', token)
  const span = element('span', 's')
  const literal: string = JSON.parse(token)
  const url = literal.length <= 16384 && /^https?:\/\//i.test(literal) && webURL(literal)
  if (url) {
    const link = element('a', '', token.slice(1, -1))
    link.href = url.href
    link.rel = 'noreferrer'
    span.append('"', link, '"')
  } else span.textContent = token
  return span
}

function tree(entry: JsonEntry) {
  let remaining = 2000
  const disclosures = new WeakMap<Element, (expanded: boolean) => void>()

  function row(item: JsonEntry, comma: boolean, index: number): HTMLElement {
    const line = element('div', 'entry')
    if (item.key !== undefined) line.append('"', element('span', 'k', item.key.slice(1, -1)), '": ')
    const children = item.children
    if (!children) line.append(value(item.token))
    else {
      const open = item.token
      line.append(element('span', 'b', open))
      if (children.length) {
        const label =
          item.key !== undefined
            ? item.key.slice(1, -1)
            : index >= 0
              ? 'item ' + (index + 1)
              : 'document'
        const toggle = element('button', 'e')
        const inner = element('div', 'blockInner')
        const more = element('button', 'more')
        let shown = 0
        function appendGroup(entries: JsonEntry[]) {
          const content = document.createDocumentFragment()
          more.remove()
          while (shown < entries.length && remaining > 0) {
            remaining--
            content.append(row(entries[shown], shown + 1 < entries.length, shown))
            shown++
          }
          if (shown < entries.length) {
            more.textContent = 'Show more (' + (entries.length - shown).toLocaleString() + ' remaining)'
            content.append(more)
          }
          inner.append(content)
        }
        more.onclick = () => {
          remaining = 2000
          appendGroup(children)
        }
        const set = (expanded: boolean) => {
          line.classList.toggle('collapsed', !expanded)
          toggle.setAttribute('aria-expanded', String(expanded))
          toggle.setAttribute('aria-label', (expanded ? 'Collapse ' : 'Expand ') + label.slice(0, 128))
          if (expanded && shown === 0) appendGroup(children)
        }
        line.dataset.size = ' // ' + children.length + (children.length === 1 ? ' item' : ' items')
        disclosures.set(line, set)
        toggle.onclick = (e) => {
          const expand = line.classList.contains('collapsed')
          remaining = 2000
          if ((e.metaKey || e.ctrlKey) && line.parentElement) {
            for (const other of line.parentElement.children) disclosures.get(other)?.(expand)
          } else set(expand)
        }
        line.prepend(toggle)
        line.append(element('span', 'ell'), inner)
        set(remaining > 0)
      }
      line.append(element('span', 'b', open === '[' ? ']' : '}'))
    }
    if (comma) line.append(',')
    return line
  }
  return row(entry, false, -1)
}

// This function runs in the document's own world. It can only read the
// page's own text and exposes no preload API. Parse lazily on console use.
function consoleValue() {
  const source = document.getElementById('jsonFormatterRaw')
  if (!source || 'json' in window) return
  let parsed = false
  let data: unknown
  function read() {
    if (!parsed) {
      data = JSON.parse(source?.textContent ?? '')
      parsed = true
    }
    return data
  }
  Object.defineProperty(window, 'json', { get: read, configurable: true })
  return () => {
    if (Object.getOwnPropertyDescriptor(window, 'json')?.get === read)
      Reflect.deleteProperty(window, 'json')
  }
}

function install() {
  if (window !== window.top || !webURL(location.href) || !acceptsJson(document.contentType)) return
  const body = document.body
  const pre = body?.firstElementChild
  // Leave pages with another viewer or any custom markup alone.
  if (
    !pre ||
    pre.tagName !== 'PRE' ||
    pre.childElementCount ||
    body.childElementCount > 2 ||
    (pre.nextElementSibling && !pre.nextElementSibling.matches('.json-formatter-container'))
  )
    return
  const raw = pre.textContent
  const root = readJsonDocument(raw, document.contentType === 'text/plain')
  if (!root) return

  const formatted = element('div', '')
  formatted.id = 'jsonFormatterParsed'
  formatted.append(tree(root))
  const original = element('pre', '', raw)
  original.id = 'jsonFormatterRaw'
  const bar = element('div', '')
  bar.id = 'optionBar'
  bar.setAttribute('role', 'group')
  bar.setAttribute('aria-label', 'JSON Formatter')
  const plain = element('button', '', 'Raw')
  plain.id = 'buttonPlain'
  const parsed = element('button', '', 'Parsed')
  parsed.id = 'buttonFormatted'
  bar.append(plain, parsed)
  function show(parsedView: boolean) {
    original.hidden = parsedView
    formatted.hidden = !parsedView
    parsed.classList.toggle('selected', parsedView)
    plain.classList.toggle('selected', !parsedView)
    parsed.setAttribute('aria-pressed', String(parsedView))
    plain.setAttribute('aria-pressed', String(!parsedView))
  }
  plain.onclick = () => show(false)
  parsed.onclick = () => show(true)
  show(true)

  const sheet = new CSSStyleSheet()
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  const before = Array.from(body.childNodes)
  body.replaceChildren(bar, formatted, original)
  let removeConsole: (() => void) | undefined
  try {
    removeConsole = contextBridge.executeInMainWorld({ func: consoleValue }) as typeof removeConsole
  } catch {
    // The viewer is still usable if the main world is unavailable.
  }
  return {
    theme(mode: JsonDisplay) {
      const colors =
        mode === 'device'
          ? '@media (prefers-color-scheme: dark) {' + dark + '}'
          : mode === 'dark'
            ? dark
            : ''
      sheet.replaceSync(styles + '\n' + colors + '\n' + controls)
    },
    remove() {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet)
      if (body.contains(original)) body.replaceChildren(...before)
      try {
        removeConsole?.()
      } catch {
        /* The document has gone away. */
      }
    },
  }
}

let viewer: ReturnType<typeof install>
let selected: JsonDisplay | undefined
export function configureJSON(mode: JsonDisplay) {
  if (mode === selected) return
  selected = mode
  if (mode === 'off') {
    viewer?.remove()
    viewer = undefined
  } else {
    viewer ??= install()
    viewer?.theme(mode)
  }
}
