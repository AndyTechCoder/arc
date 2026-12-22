import { sendGuestMessage } from './guestMessage'
import { ipcRenderer } from 'electron'
import type { ZapGroup, ZapBox, ZapRequest, ZapResponse } from '../shared/zap'
import { documentViewport, viewportFraction } from '../shared/pageViewport'

function bounds(el: Element): ZapBox {
  return viewportFraction(el.getBoundingClientRect(), documentViewport())
}

// Keep the search small even on documents with thousands of repeated
// rows. Never build a selector out of text content, URLs or form values.
const tag = (el: Element) => CSS.escape(el.localName)
function parts(el: Element) {
  const result: string[] = []
  if (el.id && el.id.length < 100) result.push('#' + CSS.escape(el.id))
  for (const key of ['data-testid', 'role', 'lang', 'type']) {
    const attr = el.getAttribute(key)
    if (attr && /^[\w-]{1,64}$/.test(attr)) result.push('[' + key + '="' + attr + '"]')
  }
  const classes: string[] = []
  for (const c of el.classList) {
    if (c.length < 72 && !/\d{5}|^[a-z0-9]{12,}$/i.test(c)) classes.push('.' + CSS.escape(c))
    if (classes.length === 3) break
  }
  if (classes.length > 1) result.push(classes.join(''))
  for (const c of classes) result.push(c, tag(el) + c)
  result.push(tag(el))
  return result
}
function structural(el: Element) {
  const chain: string[] = []
  for (
    let node: Element | null = el;
    node && node !== document.documentElement;
    node = node.parentElement
  ) {
    let n = 1
    for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
      if (prev.localName === node.localName) n++
    }
    chain.unshift(tag(node) + ':nth-of-type(' + n + ')')
    if (chain.length >= 40) break
  }
  return chain.join(' > ')
}

function alternatives(el: Element): ZapGroup[] {
  const found = new Map<number, string>()
  const seen = new Set<string>()
  function add(selector: string) {
    if (seen.has(selector) || selector.length > 1024) return
    seen.add(selector)
    try {
      const matches = document.querySelectorAll(selector)
      if (!matches.length || matches.length > 100 || found.has(matches.length) || !el.matches(selector))
        return
      // A generic div or span should not turn a single row into an offer
      // to hide the whole surrounding page, or highlight a child twice.
      if (
        matches.length > 1 &&
        Array.from(matches).some((item) => item !== el && (item.contains(el) || el.contains(item)))
      )
        return
      found.set(matches.length, selector)
    } catch {
      /* Some XML names are not valid CSS selectors. */
    }
  }
  const own = parts(el)
  for (const name of own) add(name)
  const short = own.filter((x) => !x.startsWith('#')).slice(0, 2)
  if (!short.includes(tag(el))) short.push(tag(el))
  let node = el.parentElement
  for (let depth = 0; node && node !== document.body && depth < 4; depth++, node = node.parentElement) {
    const names = parts(node)
    for (const prefix of new Set([
      names[0],
      names.find((x) => x.startsWith('.')) ?? tag(node),
      tag(node),
    ])) {
      for (const tail of short) {
        if (seen.size >= 42) break
        add(prefix + (depth === 0 ? ' > ' : ' ') + tail)
      }
    }
  }
  if (!found.has(1)) add(structural(el))
  if (!found.has(1)) return []
  return [...found].sort(([a], [b]) => a - b).map(([count, selector]) => ({ count, selector }))
}
function boxes(group: ZapGroup) {
  const shown: ZapBox[] = []
  const matches = document.querySelectorAll(group.selector)
  for (let i = 0; i < matches.length && i < 100; i++) {
    const box = bounds(matches[i])
    if (
      box.width > 0 &&
      box.height > 0 &&
      box.x < 1 &&
      box.y < 1 &&
      box.x + box.width > 0 &&
      box.y + box.height > 0
    )
      shown.push(box)
  }
  return shown
}
function reply(value: ZapResponse) {
  sendGuestMessage('zap-result', value)
}
let active = false
let pending = 0
let groups: ZapGroup[] = []
let selected: Element | undefined
function changed() {
  if (!active || pending) return
  pending = requestAnimationFrame(() => {
    pending = 0
    if (active) reply({ type: 'scroll' })
  })
}
document.addEventListener('scroll', changed, { passive: true, capture: true })
window.visualViewport?.addEventListener('scroll', changed, { passive: true })
window.addEventListener('resize', () => {
  if (active && selected?.isConnected) reply({ type: 'layout', box: bounds(selected) })
  else changed()
})
ipcRenderer.on('zap-point', (_, query: ZapRequest) => {
  active = query.type !== 'clear'
  if (query.type === 'clear') {
    groups = []
    selected = undefined
    if (pending) cancelAnimationFrame(pending)
    pending = 0
    return
  }
  if (query.type === 'preview') {
    const group = groups[query.index]
    if (group) reply({ type: 'preview', index: query.index, boxes: boxes(group) })
    return
  }
  const view = documentViewport()
  // The host encodes both axes relative to the width while the shelf opens.
  const el = document.elementFromPoint(view.x + query.x * view.width, view.y + query.y * view.width)
  const target = el && el !== document.body && el !== document.documentElement ? el : undefined
  if (query.type === 'hover') {
    selected = undefined
    reply({ type: 'hover', box: target && bounds(target) })
    return
  }
  // Ignore a resize or scroll queued before this click. Its bounding
  // rectangle is already reflected by this synchronous hit test.
  if (pending) cancelAnimationFrame(pending)
  pending = 0
  selected = target
  groups = target ? alternatives(target) : []
  reply({ type: 'select', pick: target && groups.length ? { box: bounds(target), groups } : undefined })
})
