import { sendGuestMessage } from './guestMessage'
import { ipcRenderer } from 'electron'
import { detectAll } from 'tinyld/light'
import { languageCode, type TranslationBatch, type TranslationTask } from '../shared/languages'

// All node references stay inside the document's isolated preload. A new
// navigation owns a different key even if the URL and guest ID are unchanged.
let key = ''
let active: ReturnType<typeof translateDocument> | undefined
const protectedText =
  'script,style,noscript,template,code,pre,kbd,samp,svg,math,canvas,textarea,input,select,[contenteditable]:not([contenteditable="false"]),[role=textbox]'
const skip = protectedText + ',.notranslate,[hidden],[aria-hidden=true]'
function allowed(node: Text) {
  const el = node.parentElement
  return (
    !!el &&
    el instanceof HTMLElement &&
    el.translate &&
    !el.isContentEditable &&
    !!document.body?.contains(el) &&
    !el.closest(skip)
  )
}
function meaningful(value: string) {
  return /\p{L}/u.test(value) && !/^(?:https?:\/\/|www\.)\S+$|^\S+@\S+\.\S+$/i.test(value)
}
function detect() {
  const root = document.documentElement
  if (
    !root ||
    !document.body ||
    !root.translate ||
    document.querySelector('meta[name="google"][content*="notranslate" i]')
  )
    return ''
  const declared = languageCode(
    root.lang ||
      document
        .querySelector<HTMLMetaElement>('meta[http-equiv="content-language" i]')
        ?.content.split(',')[0],
  )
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
function identify() {
  active?.restore()
  active = undefined
  key = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
  sendGuestMessage('language', { code: detect(), document: key })
}
document.addEventListener('DOMContentLoaded', identify, { once: true })
window.addEventListener('pageshow', (e) => {
  if (e.persisted) identify()
})

type Part = { node: Text; raw: string; source: string }
function translateDocument(job: string) {
  const restored = new WeakMap<Text, { raw: string; applied: string }>()
  const pending = new Set<Text>()
  const memo = new Map<string, string>()
  let inFlight: Part[] | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let initial = true
  let disposed = false

  function apply({ node, raw, source }: Part, output: string) {
    if (!output || source === output || !node.isConnected || node.data !== raw || !allowed(node)) return
    const result = raw.replace(source, () => output)
    restored.set(node, { raw, applied: result })
    node.data = result
  }
  // A page may hide or detach a translated section and bring it back
  // after Use Original. Never retain it, replace later edits or write
  // through a node the site moved into an editor or another document.
  function revert(node: Text) {
    pending.delete(node)
    const previous = restored.get(node)
    if (!previous) return
    restored.delete(node)
    if (
      node.ownerDocument === document &&
      node.data === previous.applied &&
      !node.parentElement?.closest(protectedText)
    )
      node.data = previous.raw
  }
  function visit(element: Node, callback: (text: Text) => void) {
    if (element instanceof Text) {
      callback(element)
      return
    }
    const nodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = nodes.nextNode())) callback(node as Text)
  }
  function queue(node: Text) {
    if (pending.size >= 30_000 || !node.length || restored.get(node)?.applied === node.data) return
    if (node.length <= 20_000 && meaningful(node.data.trim()) && allowed(node)) pending.add(node)
  }
  function send(first: boolean) {
    if (disposed || inFlight) return
    const batch: Part[] = []
    const lines = new Set<string>()
    let chars = 0
    for (const node of pending) {
      pending.delete(node)
      const raw = node.data
      if (!node.isConnected || !allowed(node) || restored.get(node)?.applied === raw) continue
      const source = raw.trim()
      if (!meaningful(source)) continue
      const item = { node, raw, source }
      if (memo.has(source)) {
        apply(item, memo.get(source)!)
        continue
      }
      batch.push(item)
      if (!lines.has(source)) chars += source.length
      lines.add(source)
      if (lines.size >= (first ? 10 : 36) || chars >= (first ? 530 : 2400)) break
    }
    if (!batch.length && !first) return
    inFlight = batch
    const message: TranslationBatch = { document: key, job, lines: [...lines], initial }
    sendGuestMessage('translation-batch', message)
    initial = false
  }
  const monitor = new MutationObserver((changes) => {
    const body = document.body
    for (const c of changes) {
      if (c.type === 'characterData') {
        if (c.target instanceof Text) queue(c.target)
      } else if (c.type === 'attributes') {
        const element = c.target
        if (!body || !(element instanceof HTMLElement) || !element.translate || element.closest(skip))
          continue
        if (body.contains(element)) visit(element, queue)
        else if (element.contains(body)) visit(body, queue)
      } else {
        for (const child of c.removedNodes) if (!body?.contains(child)) visit(child, revert)
        for (const child of c.addedNodes) {
          if (body?.contains(child)) visit(child, queue)
          else if (body && child.contains(body)) visit(body, queue)
        }
      }
    }
    if (pending.size && !inFlight && timer === undefined)
      timer = setTimeout(() => {
        timer = undefined
        send(false)
      }, 180)
  })
  visit(document.body, queue)
  // Same-document navigation may replace the entire body. Observe its
  // owner, but only collect text that is inside the current body.
  monitor.observe(document, {
    subtree: true,
    characterData: true,
    childList: true,
    attributeFilter: ['hidden', 'aria-hidden', 'translate'],
  })
  send(true)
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
      send(false)
    },
    restore() {
      disposed = true
      monitor.disconnect()
      clearTimeout(timer)
      if (document.body) visit(document.body, revert)
    },
  }
}

ipcRenderer.on('translation', (_, task: TranslationTask) => {
  if (!key || key !== task.document) return
  if (task.op === 'apply') {
    if (active?.job === task.job) active.accept(task.results)
    return
  }
  active?.restore()
  active = task.op === 'begin' && document.body ? translateDocument(task.job) : undefined
})
