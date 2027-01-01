import { translationQueue } from './translationQueue'
import { sentenceFor, unchanged, unpackSentence, type Sentence } from './translationSentence'
import { sendGuestMessage } from './guestMessage'
import { ipcRenderer } from 'electron'
import { detectAll } from 'tinyld/light'
import { languageCode, type TranslationBatch, type TranslationTask } from '../shared/languages'
import {
  allowed,
  declaredLanguage,
  editableOrProtected,
  languageSample,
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
function detect(roots: ShadowRoot[]) {
  if (!document.body || !translatable(document)) return ''
  const declared = declaredLanguage(document)
  if (declared) return declared
  const sample = languageSample(document.body, roots)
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
    const roots: ShadowRoot[] = []
    const next = detect(roots)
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
    const options = {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['hidden', 'aria-hidden', 'translate'],
    }
    text.observe(document.body, options)
    for (const shadow of roots) text.observe(shadow, options)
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

type Part = {
  node: Text
  owner: Document
  raw: string
  source: string
  sentence?: Sentence
  cacheKey: string
}
function translateDocument(job: string, from: string) {
  const restored = new WeakMap<Text, { owner: Document; raw: string; applied: string }>()
  const pending = translationQueue()
  const memo = new Map<string, string>()
  const separate = new WeakSet<Text>()
  let inFlight: Part[] | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let empty: ReturnType<typeof setTimeout> | undefined
  let initial = true
  let disposed = false

  function write(node: Text, raw: string, applied: string) {
    if (raw === applied) return
    restored.set(node, { owner: node.ownerDocument, raw, applied })
    node.data = applied
  }
  function apply({ node, owner, raw, source, sentence }: Part, output: string) {
    if (sentence) {
      const current = sentence.pieces.every(
        ({ node }) => node.ownerDocument === owner && documents.has(node),
      )
      const results =
        current && unchanged(sentence) && unpackSentence(sentence.pieces, output, sentence.leadingPhrase)
      if (!results) {
        // A reordering or a site edit can break the correspondence.
        // Fall back once to individual nodes with their current text.
        for (const { node } of sentence.pieces) {
          if (!node.isConnected || node.ownerDocument !== owner || !documents.has(node)) continue
          separate.add(node)
          queue(node)
        }
      } else if (source !== output) {
        sentence.pieces.forEach(({ node, raw }, i) => write(node, raw, results[i]))
      }
      return
    }
    if (node.ownerDocument !== owner || !documents.has(node)) return
    if (!output || source === output || !node.isConnected || node.data !== raw || !allowed(node)) return
    write(
      node,
      raw,
      raw.replace(source, () => output),
    )
  }
  // A page may hide or detach a translated section and bring it back
  // after Use Original. Never retain it, replace later edits or write
  // through a node the site moved into an editor or another document.
  function revert(node: Text, owner: Document) {
    pending.drop(node, owner)
    const previous = restored.get(node)
    if (previous?.owner !== owner) return
    restored.delete(node)
    if (node.ownerDocument === owner && node.data === previous.applied && !editableOrProtected(node))
      node.data = previous.raw
  }
  function queue(node: Text) {
    if (node.length > 20_000) return
    const previous = restored.get(node)
    if (!node.length && !previous) return
    if (!allowed(node)) {
      if (previous && !editableOrProtected(node)) revert(node, previous.owner)
      else pending.drop(node, node.ownerDocument)
      return
    }
    if (previous?.applied !== node.data && meaningful(node.data.trim())) pending.add(node)
  }
  function send(expired = false) {
    if (disposed || inFlight) return
    const first = initial
    const batch: Part[] = []
    const lines = new Map<string, string>()
    const inline: number[] = []
    let chars = 0
    // A scroll can happen while the worker is busy. Keep even the
    // offscreen batches short so the next visible lines needn't wait.
    const near = first || pending.reading
    for (const { node, owner } of pending.take()) {
      if (node.ownerDocument !== owner || !documents.has(node)) continue
      if (node.length > 20_000 || !node.isConnected || !allowed(node)) continue
      const raw = node.data
      if (restored.get(node)?.applied === raw) continue
      if (!meaningful(raw.trim())) continue
      const sentence = sentenceFor(
        node,
        (part) =>
          !separate.has(part) &&
          !restored.has(part) &&
          (part === node || pending.has(part) || /^[\s\p{P}]*$/u.test(part.data)),
      )
      if (sentence) for (const piece of sentence.pieces) pending.drop(piece.node, owner)
      const source = sentence?.source ?? raw.trim()
      const cacheKey = (sentence ? 'h' : 't') + source
      const item = { node, owner, raw, source, sentence, cacheKey }
      if (memo.has(cacheKey)) {
        apply(item, memo.get(cacheKey)!)
        continue
      }
      batch.push(item)
      if (!lines.has(cacheKey)) {
        chars += source.length
        if (sentence) inline.push(lines.size)
        lines.set(cacheKey, source)
      }
      if (lines.size >= (near ? 10 : 12) || chars >= (near ? 530 : 700)) break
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
      lines: [...lines.values()],
      inline,
      initial,
      more: pending.size > 0,
    }
    sendGuestMessage('translation-batch', message)
    initial = false
  }
  const documents = watchTranslationDocuments(from, queue, revert, () => {
    if (pending.size && !pending.waiting && !inFlight && timer === undefined)
      timer = setTimeout(
        () => {
          timer = undefined
          send()
        },
        initial ? 0 : 180,
      )
  })
  pending.begin(send)
  return {
    job,
    accept(results: string[]) {
      if (!inFlight || disposed) return
      let index = 0
      const translations = new Map<string, string>()
      for (const part of inFlight) {
        if (!translations.has(part.cacheKey)) {
          const value = results[index++] || part.source
          translations.set(part.cacheKey, value)
          if (memo.size < 4000) memo.set(part.cacheKey, value)
        }
        apply(part, translations.get(part.cacheKey)!)
      }
      inFlight = undefined
      send()
    },
    restore() {
      disposed = true
      documents.stop()
      pending.stop()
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
