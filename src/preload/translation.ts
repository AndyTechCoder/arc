import { sendGuestMessage } from './guestMessage'
import { ipcRenderer } from 'electron'
import { detectAll } from 'tinyld/light'
import { languageCode, type TranslationBatch, type TranslationTask } from '../shared/languages'
import {
  allowed,
  declaredLanguage,
  editableOrProtected,
  translatable,
  watchTranslationDocuments,
} from './translationDocuments'

// All node references stay inside the document's isolated preload. A new
// navigation owns a different key even if the URL and guest ID are unchanged.
let key = ''
let active: ReturnType<typeof translateDocument> | undefined
function meaningful(value: string) {
  return /\p{L}/u.test(value) && !/^(?:https?:\/\/|www\.)\S+$|^\S+@\S+\.\S+$/i.test(value)
}
function detect() {
  if (!document.body || !translatable(document)) return ''
  const declared = declaredLanguage(document)
  if (declared) return declared
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let sample = ''
  for (let k = 0; k < 400 && sample.length < 3500; k++) {
    const node = walker.nextNode() as Text | null
    if (!node) break
    if (allowed(node)) sample += ' ' + node.data.slice(0, 3500 - sample.length).trim()
  }
  if (sample.trim().length < 100) return ''
  const [top, next] = detectAll(sample)
  return top && top.accuracy > 0.08 && (!next || top.accuracy > next.accuracy * 1.6)
    ? (languageCode(top.lang) ?? '')
    : ''
}
let stopDetection: (() => void) | undefined
function identify() {
  stopDetection?.()
  active?.restore()
  active = undefined
  key = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  let code: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let expiry: ReturnType<typeof setTimeout> | undefined
  let samples = 0
  // Many sites deliver an empty app shell, then add the article and
  // language declaration separately. Report changes under the original
  // document key. Don't keep rescanning a feed or a short page forever.
  const text = new MutationObserver(() => schedule(false))
  const metadata = new MutationObserver((changes) => {
    if (
      changes.some(
        (c) =>
          c.target === document.documentElement ||
          (c.target as Element).localName === 'meta' ||
          [...c.addedNodes, ...c.removedNodes].some((n) => (n as Element).localName === 'meta'),
      )
    )
      schedule(true)
  })
  const root = document.documentElement
  if (root) metadata.observe(root, { attributeFilter: ['lang', 'translate'], childList: true })
  let head: HTMLHeadElement | null = null
  function report() {
    timer = undefined
    if (head !== document.head) {
      head = document.head
      if (head)
        metadata.observe(head, {
          subtree: true,
          childList: true,
          attributeFilter: ['content', 'name', 'http-equiv'],
        })
    }
    const next = detect()
    if (code !== next) {
      code = next
      sendGuestMessage('language', { code, document: key })
    }
    text.disconnect()
    if (next || ++samples >= 8 || !document.body || !root?.translate) {
      clearTimeout(expiry)
      expiry = undefined
      return
    }
    expiry ??= setTimeout(() => {
      samples = 8
      text.disconnect()
    }, 30_000)
    text.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['hidden', 'aria-hidden', 'translate'],
    })
  }
  function schedule(declared: boolean) {
    if (declared) clearTimeout(timer)
    if (declared || timer === undefined) timer = setTimeout(report, declared ? 50 : 270)
  }
  stopDetection = () => {
    metadata.disconnect()
    text.disconnect()
    clearTimeout(timer)
    clearTimeout(expiry)
    stopDetection = undefined
  }
  report()
}
document.addEventListener('DOMContentLoaded', identify, { once: true })
window.addEventListener('pagehide', () => stopDetection?.())
window.addEventListener('pageshow', (e) => {
  if (e.persisted) identify()
})

type Part = { node: Text; owner: Document; raw: string; source: string }
function translateDocument(job: string, from: string) {
  const restored = new WeakMap<Text, { owner: Document; raw: string; applied: string }>()
  const pending = new Map<Text, Document>()
  const memo = new Map<string, string>()
  let inFlight: Part[] | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let empty: ReturnType<typeof setTimeout> | undefined
  let initial = true
  let disposed = false

  function apply({ node, owner, raw, source }: Part, output: string) {
    if (node.ownerDocument !== owner || !documents.has(owner)) return
    if (!output || source === output || !node.isConnected || node.data !== raw || !allowed(node)) return
    const result = raw.replace(source, () => output)
    restored.set(node, { owner, raw, applied: result })
    node.data = result
  }
  // A page may hide or detach a translated section and bring it back
  // after Use Original. Never retain it, replace later edits or write
  // through a node the site moved into an editor or another document.
  function revert(node: Text, owner: Document) {
    if (pending.get(node) === owner) pending.delete(node)
    const previous = restored.get(node)
    if (previous?.owner !== owner) return
    restored.delete(node)
    if (node.ownerDocument === owner && node.data === previous.applied && !editableOrProtected(node))
      node.data = previous.raw
  }
  function queue(node: Text) {
    if (pending.size >= 30_000 || !node.length || restored.get(node)?.applied === node.data) return
    if (node.length <= 20_000 && meaningful(node.data.trim()) && allowed(node))
      pending.set(node, node.ownerDocument)
  }
  function send(expired = false) {
    if (disposed || inFlight) return
    const first = initial
    const batch: Part[] = []
    const lines = new Set<string>()
    let chars = 0
    for (const [node, owner] of pending) {
      pending.delete(node)
      if (node.ownerDocument !== owner || !documents.has(owner)) continue
      const raw = node.data
      if (!node.isConnected || !allowed(node) || restored.get(node)?.applied === raw) continue
      const source = raw.trim()
      if (!meaningful(source)) continue
      const item = { node, owner, raw, source }
      if (memo.has(source)) {
        apply(item, memo.get(source)!)
        continue
      }
      batch.push(item)
      if (!lines.has(source)) chars += source.length
      lines.add(source)
      if (lines.size >= (first ? 10 : 36) || chars >= (first ? 530 : 2400)) break
    }
    if (!batch.length) {
      if (!first) return
      // An automatic rule can run before an article or its frame
      // arrives. Let the observer supply the first real batch before
      // reporting an empty document. No model is requested meanwhile.
      if (!expired) {
        empty ??= setTimeout(() => send(true), 2500)
        return
      }
    }
    clearTimeout(empty)
    inFlight = batch
    const message: TranslationBatch = {
      document: key,
      job,
      lines: [...lines],
      initial,
      more: pending.size > 0,
    }
    sendGuestMessage('translation-batch', message)
    initial = false
  }
  const documents = watchTranslationDocuments(from, queue, revert, () => {
    if (pending.size && !observing && !inFlight && timer === undefined)
      timer = setTimeout(
        () => {
          timer = undefined
          send()
        },
        initial ? 0 : 180,
      )
  })
  // A restored tab or an article link can open many screens down.
  // Ask the compositor for visible paragraphs in one pass, without
  // measuring or scrolling the page once per text node. The same
  // viewport clips same-origin frames.
  let observing: IntersectionObserver | undefined
  let fallback: ReturnType<typeof setTimeout> | undefined
  function begin() {
    if (
      document.hidden ||
      (pending.size <= 10 && [...pending.keys()].reduce((sum, node) => sum + node.length, 0) <= 530)
    )
      return send()
    const observed = new Set<Element>()
    for (const node of pending.keys()) if (node.parentElement) observed.add(node.parentElement)
    if (observed.size <= 1) return send()
    const ready = (entries: IntersectionObserverEntry[]) => {
      if (!observing) return
      observing.disconnect()
      observing = undefined
      clearTimeout(fallback)
      const visible = new Set<Element>()
      for (const entry of entries)
        if (
          entry.isIntersecting &&
          entry.intersectionRect.height > 0 &&
          entry.intersectionRect.width > 0
        )
          visible.add(entry.target)
      const rest: Text[] = []
      for (const node of pending.keys())
        if (!node.parentElement || !visible.has(node.parentElement)) rest.push(node)
      if (rest.length < pending.size) {
        for (const node of rest) {
          const owner = pending.get(node)!
          pending.delete(node)
          pending.set(node, owner)
        }
      }
      send()
    }
    observing = new IntersectionObserver(ready)
    for (const parent of observed) observing.observe(parent)
    // An occluded window may not deliver intersections.
    fallback = setTimeout(() => ready([]), 100)
  }
  begin()
  return {
    job,
    accept(results: string[]) {
      if (!inFlight || disposed) return
      let index = 0
      const translations = new Map<string, string>()
      for (const part of inFlight) {
        if (!translations.has(part.source)) {
          const value = results[index++] || part.source
          translations.set(part.source, value)
          if (memo.size < 4000) memo.set(part.source, value)
        }
        apply(part, translations.get(part.source)!)
      }
      inFlight = undefined
      send()
    },
    restore() {
      disposed = true
      documents.stop()
      observing?.disconnect()
      observing = undefined
      clearTimeout(fallback)
      pending.clear()
      clearTimeout(empty)
      clearTimeout(timer)
    },
  }
}

ipcRenderer.on('translation', (_, task: TranslationTask) => {
  if (!key || key !== task.document) return
  if (task.op === 'apply') {
    if (active?.job === task.job) active.accept(task.results)
    return
  }
  // Use Original, Cancel and failures stick for this document.
  stopDetection?.()
  active?.restore()
  active = task.op === 'begin' && document.body ? translateDocument(task.job, task.from) : undefined
})
