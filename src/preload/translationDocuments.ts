import { languageCode } from '../shared/languages'
import { sameOriginDocuments } from '../shared/sameOriginDocuments'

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

// Elements from an iframe use that frame's constructors.
function included(el: Element | null) {
  if (!el || el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return false
  const html = el as HTMLElement
  const owner = html.ownerDocument
  return (
    owner.designMode !== 'on' &&
    html.translate &&
    !html.isContentEditable &&
    !!owner.body?.contains(el) &&
    !el.closest(skip)
  )
}
export function allowed(node: Text) {
  return included(node.parentElement)
}
export function editableOrProtected(node: Text) {
  return node.ownerDocument.designMode === 'on' || !!node.parentElement?.closest(protectedText)
}

function visit(element: Node, callback: (text: Text) => void) {
  if (element.nodeType === Node.TEXT_NODE) return callback(element as Text)
  const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = nodes.nextNode())) callback(node as Text)
}
const frames = 'iframe,frame'
function hasFrame(node: Node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return false
  const el = node as Element
  return el.matches(frames) || !!el.querySelector(frames)
}

// The guest owns one translation job. Only reachable documents in
// its source language can add text to that job. Navigation can change
// the document without adding or removing its embedding element.
export function watchTranslationDocuments(
  from: string,
  queue: (node: Text) => void,
  revert: (node: Text, owner: Document) => void,
  flush: () => void,
) {
  const scopes = new Map<Document, () => void>()
  function reconcile() {
    const next = new Set([document])
    for (const doc of sameOriginDocuments()) {
      if (doc === document) continue
      const host = doc.defaultView?.frameElement
      if (!host || !next.has(host.ownerDocument) || !included(host) || !translatable(doc)) continue
      const declared = declaredLanguage(doc)
      if (!declared || declared === from) next.add(doc)
    }
    for (const [doc, stop] of scopes) {
      if (!next.has(doc)) {
        stop()
        scopes.delete(doc)
      }
    }
    for (const doc of next) if (!scopes.has(doc)) scopes.set(doc, watch(doc))
  }
  function watch(owner: Document) {
    const restore = (text: Text) => revert(text, owner)
    function loaded(event: Event) {
      if (!(event.target as Element | null)?.matches?.(frames)) return
      reconcile()
      flush()
    }
    const monitor = new MutationObserver((changes) => {
      const body = owner.body
      let check = false
      for (const c of changes) {
        if (c.type === 'characterData') {
          if (c.target.nodeType === Node.TEXT_NODE) queue(c.target as Text)
        } else if (c.type === 'attributes') {
          const element = c.target as Element
          check ||=
            element === owner.documentElement || element.localName === 'meta' || hasFrame(element)
          if (!body) continue
          if (included(element)) visit(element, queue)
          else if (element.contains(body) && included(body)) visit(body, queue)
        } else {
          for (const child of c.removedNodes) {
            check ||= hasFrame(child) || (child as Element).localName === 'meta'
            if (!body?.contains(child)) visit(child, restore)
          }
          for (const child of c.addedNodes) {
            check ||= hasFrame(child) || (child as Element).localName === 'meta'
            if (body?.contains(child)) visit(child, queue)
            else if (body && child.contains(body)) visit(body, queue)
          }
        }
      }
      if (check) reconcile()
      flush()
    })
    if (owner.body) visit(owner.body, queue)
    monitor.observe(owner, {
      subtree: true,
      characterData: true,
      childList: true,
      attributeFilter: ['hidden', 'aria-hidden', 'translate', 'lang', 'content', 'name', 'http-equiv'],
    })
    owner.addEventListener('load', loaded, true)
    return () => {
      monitor.disconnect()
      owner.removeEventListener('load', loaded, true)
      if (owner.body) visit(owner.body, restore)
    }
  }
  reconcile()
  return {
    has: (doc: Document) => scopes.has(doc),
    stop: () => {
      for (const stop of scopes.values()) stop()
      scopes.clear()
    },
  }
}
