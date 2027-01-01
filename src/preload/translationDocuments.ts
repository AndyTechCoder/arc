import { languageCode } from '../shared/languages'

const protectedText =
  'script,style,noscript,template,code,pre,kbd,samp,svg,math,canvas,textarea,input,select,[contenteditable]:not([contenteditable="false"]),[role=textbox]'
const skip = protectedText + ',.notranslate,[hidden],[aria-hidden=true]'

export function declaredLanguage(owner: Document) {
  return languageCode(
    owner.documentElement?.lang ||
      owner
        .querySelector<HTMLMetaElement>('meta[http-equiv="content-language" i]')
        ?.content.split(',')[0],
  )
}
export function translatable(owner: Document) {
  return (
    owner.designMode !== 'on' &&
    !!owner.documentElement?.translate &&
    !owner.querySelector('meta[name="google"][content*="notranslate" i]')
  )
}

type Scope = Document | ShadowRoot
const ownerOf = (scope: Scope) => (scope.ownerDocument ?? scope) as Document

// Each iframe has its own constructors. Only descend into roots exposed
// by the page. A text node can sit directly inside a shadow root.
function host(node: Node | null) {
  if (node?.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return null
  const root = node as ShadowRoot
  return root.mode === 'open' && root.host.shadowRoot === root ? root.host : null
}

export function textContainer(node: Text) {
  return node.assignedSlot || node.parentElement || host(node.parentNode)
}

// Check the original DOM tree and the place the reader sees the text.
// For example, light DOM can be projected into an editor's slot.
function excluded(element: Element, restoring = false) {
  const selector = restoring ? protectedText : skip
  let start: Element | null = element
  for (let hop = 0; start && hop < 64; hop++) {
    if (
      start.closest(selector) ||
      (!restoring && (!(start as HTMLElement).translate || (start as HTMLElement).isContentEditable))
    )
      return true
    let current: Element = start
    while (current.parentElement && !current.assignedSlot) current = current.parentElement
    if (current.assignedSlot) {
      start = current.assignedSlot
    } else if (current.parentNode?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
      start = host(current.parentNode)
      if (!start) return true
    } else {
      return !restoring && !start.ownerDocument.body?.contains(start)
    }
  }
  return true
}

function included(el: Element | null) {
  return (
    !!el &&
    el.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
    el.ownerDocument.designMode !== 'on' &&
    !excluded(el)
  )
}

export function allowed(node: Text) {
  return included(textContainer(node))
}

export function editableOrProtected(node: Text) {
  const container = textContainer(node)
  return (
    node.ownerDocument.designMode === 'on' ||
    (container ? excluded(container, true) : !!node.parentNode && !node.parentElement)
  )
}

// Sample in document order so an article in a component can contribute
// before a long footer. Keep discovery bounded even on a text-free page.
// Return the roots visited so the existing short-lived observer can see
// changes inside an initially empty shell.
export function languageSample(body: HTMLElement, roots: ShadowRoot[]) {
  let remaining = 400
  let elements = 8192
  let sample = ''
  function read(scope: HTMLElement | ShadowRoot) {
    const walk = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    let node: Node | null
    while (remaining && elements && sample.length < 3500 && (node = walk.nextNode())) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        elements--
        const element = node as Element
        const root = element.shadowRoot
        if (root && roots.length < 64 && included(element)) {
          roots.push(root)
          read(root)
        }
      } else {
        remaining--
        const text = node as Text
        if (allowed(text)) sample += ' ' + text.data.slice(0, 3499 - sample.length).trim()
      }
    }
  }
  read(body)
  return sample
}

function metadata(node: Node) {
  const name = (node as Element).localName
  return name === 'meta' || name === 'head' || name === 'html'
}

const frames = 'iframe,frame'
function visit(root: Node, text: (node: Text) => void, element?: (node: Element) => void) {
  if (root.nodeType === Node.TEXT_NODE) return text(root as Text)
  if (element && root.nodeType === Node.ELEMENT_NODE) element(root as Element)
  const nodes = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | (element ? NodeFilter.SHOW_ELEMENT : 0),
  )
  let node: Node | null
  while ((node = nodes.nextNode())) {
    if (node.nodeType === Node.TEXT_NODE) text(node as Text)
    else element?.(node as Element)
  }
}

// Track only the hosts discovered while walking article text. Changes to
// a single paragraph should not require rescanning the entire document.
// Recheck reachability on removal, frame navigation or a host opt-out.
export function watchTranslationDocuments(
  from: string,
  queue: (node: Text) => void,
  revert: (node: Text, owner: Document) => void,
  flush: () => void,
) {
  const scopes = new Map<Scope, ReturnType<typeof watch>>()
  let enabled = translatable(document)

  function reconcile() {
    const next = new Set<Scope>([document])
    let documents = 1
    let roots = 0
    for (const scope of next) {
      let watching = scopes.get(scope)
      // An existing component can move between documents. End the
      // previous observer before wiring it to its new owner.
      if (watching && watching.owner !== ownerOf(scope)) {
        watching.stop()
        watching = undefined
      }
      if (!watching) {
        watching = watch(scope)
        scopes.set(scope, watching)
      }
      if (!enabled) break
      for (const el of watching.hosts) {
        const shadow = el.shadowRoot
        if (shadow ? roots >= 512 : documents >= 64) continue
        if (el.getRootNode() !== scope || !included(el)) continue
        if (shadow) {
          next.add(shadow)
          roots++
        } else {
          // contentDocument is null for inaccessible documents.
          const child = (el as HTMLIFrameElement).contentDocument
          if (!child || !translatable(child)) continue
          const declared = declaredLanguage(child)
          if (declared && declared !== from) continue
          next.add(child)
          documents++
        }
      }
    }
    for (const [scope, watching] of scopes) {
      if (!next.has(scope)) {
        watching.stop()
        scopes.delete(scope)
      }
    }
  }

  function watch(scope: Scope) {
    const owner = ownerOf(scope)
    const body = () => (scope === owner ? owner.body : scope)
    const hosts = new Set<Element>()
    const restore = (text: Text) => revert(text, owner)
    const update = (text: Text) => {
      if (enabled) queue(text)
    }
    let check = false
    function add(el: Element) {
      if (!el.shadowRoot && !el.matches(frames)) return
      check = true
      hosts.add(el)
    }
    function remove(el: Element) {
      if (hosts.delete(el)) check = true
    }
    function loaded(event: Event) {
      if (!(event.target as Element | null)?.matches?.(frames)) return
      reconcile()
      flush()
    }
    const monitor = new MutationObserver((changes) => {
      const root = body()
      let language = false
      check = false
      for (const c of changes) {
        if (c.type === 'characterData') {
          if (c.target.nodeType === Node.TEXT_NODE) update(c.target as Text)
        } else if (c.type === 'attributes') {
          const element = c.target as Element
          // Animations often change classes on every frame. Only rescan
          // when a change can affect what the page wants translated.
          if (
            c.attributeName === 'class' &&
            /(?:^|\s)notranslate(?:\s|$)/.test(c.oldValue ?? '') ===
              element.classList.contains('notranslate')
          )
            continue
          if (
            c.attributeName === 'role' &&
            c.oldValue !== 'textbox' &&
            !element.matches('[role=textbox]')
          )
            continue
          language ||= metadata(element)
          check ||= !!hosts.size
          if (!root) continue
          if (root.contains(element)) visit(element, update, add)
          else if (element.contains(root)) visit(root, update, add)
        } else {
          for (const child of c.removedNodes) {
            language ||= metadata(child)
            if (!root?.contains(child)) visit(child, restore, remove)
          }
          for (const child of c.addedNodes) {
            language ||= metadata(child)
            if (root?.contains(child)) visit(child, update, add)
            else if (root && child.contains(root)) visit(root, update, add)
          }
        }
      }
      if (check || language) {
        if (language && scope === document) {
          const previous = enabled
          enabled = translatable(document)
          if (root && previous !== enabled) visit(root, enabled ? update : restore)
        }
        reconcile()
      }
      flush()
    })
    const initial = body()
    if (initial) visit(initial, update, add)
    monitor.observe(scope, {
      subtree: true,
      characterData: true,
      childList: true,
      attributeOldValue: true,
      attributeFilter: [
        'hidden',
        'aria-hidden',
        'translate',
        'lang',
        'content',
        'name',
        'http-equiv',
        'class',
        'role',
        'contenteditable',
      ],
    })
    scope.addEventListener('load', loaded, true)
    return {
      owner,
      hosts,
      stop() {
        monitor.disconnect()
        scope.removeEventListener('load', loaded, true)
        const root = body()
        if (root) visit(root, restore)
      },
    }
  }
  reconcile()
  return {
    has: (node: Text) => enabled && scopes.has(node.getRootNode() as Scope),
    stop: () => {
      for (const watching of scopes.values()) watching.stop()
      scopes.clear()
    },
  }
}
