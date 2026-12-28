import { ipcRenderer } from 'electron'
import { sameOriginDocuments } from '../shared/sameOriginDocuments'

// A declarative predicate cannot inject code or read back text. Keep all
// DOM access in the isolated guest preload. Return only selector indices
// to the owning browser process and stop observing with the last rule.
let stop: (() => void) | undefined
const changes = [
  'load',
  'input',
  'change',
  'focusin',
  'focusout',
  'transitionend',
  'animationend',
  'visibilitychange',
  'toggle',
  'pageshow',
]

function displayed(elem: Element) {
  return elem.checkVisibility({ visibilityProperty: true })
}

function displayedFrame(doc: Document) {
  for (
    let frame = doc.defaultView?.frameElement;
    frame;
    frame = frame.ownerDocument.defaultView?.frameElement
  )
    if (!displayed(frame)) return false
  return true
}

function watch(token: number, selectors: string[]) {
  const valid = selectors.map((s) => CSS.supports('selector(' + s + ')'))
  const targets = new Set<Document>()
  const observer = new MutationObserver(schedule)
  let last = ''
  let timer: number | undefined
  let delay = 80
  function schedule() {
    timer ??= window.setTimeout(evaluate, delay)
  }
  function forget(owner: Document) {
    for (const type of changes) owner.removeEventListener(type, schedule, true)
    targets.delete(owner)
  }
  function evaluate() {
    timer = undefined
    const started = performance.now()
    observer.disconnect()
    const documents = sameOriginDocuments()
    for (const owner of targets) if (!documents.includes(owner)) forget(owner)
    const matches = new Set<number>()
    for (const owner of documents) {
      if (!targets.has(owner)) {
        targets.add(owner)
        for (const type of changes) owner.addEventListener(type, schedule, true)
      }
      observer.observe(owner, { subtree: true, childList: true, attributes: true, characterData: true })
      if (!displayedFrame(owner)) continue
      for (let i = 0; i < selectors.length; i++) {
        if (matches.has(i) || !valid[i]) continue
        try {
          const first = owner.querySelector(selectors[i])
          if (!first) continue
          if (displayed(first)) matches.add(i)
          else {
            // A selector matching every option of a large hidden list must
            // not force unbounded synchronous layout checks on every edit.
            let checked = 0
            for (const node of owner.querySelectorAll(selectors[i])) {
              if (++checked > 512) break
              if (displayed(node)) {
                matches.add(i)
                break
              }
            }
          }
        } catch {
          valid[i] = false
        }
      }
    }
    const ids = [...matches].sort((a, b) => a - b)
    const signature = ids.join(',')
    if (signature !== last) ipcRenderer.send('arc:matched-selectors', token, ids)
    last = signature
    delay = Math.max(80, Math.min(1000, (performance.now() - started) * 10))
  }
  window.addEventListener('resize', schedule)
  evaluate()
  return () => {
    observer.disconnect()
    for (const owner of targets) forget(owner)
    window.removeEventListener('resize', schedule)
    window.clearTimeout(timer)
  }
}

if (process.isMainFrame)
  ipcRenderer.on('arc:page-selectors', (_, token: number, selectors: string[]) => {
    stop?.()
    stop = selectors.length ? watch(token, selectors) : undefined
  })
