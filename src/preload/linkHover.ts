import { documentViewport } from '../shared/pageViewport'
import { sendGuestMessage } from './guestMessage'
import { automaticPreview, hoverDelay, type HoverLink } from '../shared/hoverCard'

let stop: (() => void) | undefined
export function watchHoverLinks(enabled: boolean) {
  if (!enabled) {
    stop?.()
    stop = undefined
    return
  }
  if (stop || !/^https?:$/.test(location.protocol)) return
  const supported = automaticPreview(location.hostname)
  const controller = new AbortController()
  const options = { capture: true, passive: true, signal: controller.signal }
  let anchor: HTMLAnchorElement | undefined
  let href = ''
  let timer = 0
  let x = 0,
    y = 0
  let pending = false
  let shown = false
  let guard: MutationObserver | undefined

  function end(immediate = true) {
    clearTimeout(timer)
    pending = false
    anchor = undefined
    guard?.disconnect()
    guard = undefined
    if (shown) sendGuestMessage('summary-leave', immediate)
    // Crossing into the preview only requests a delayed dismissal. The
    // chrome can keep it open while hovered. A subsequent viewport change
    // must still retire that card at its old position.
    if (immediate) shown = false
  }
  function ready() {
    if (
      !anchor ||
      !anchor.isConnected ||
      !anchor.matches(':hover') ||
      anchor.href !== href ||
      document.hidden ||
      document.fullscreenElement
    )
      return end()
    const box =
      Array.from(anchor.getClientRects()).find(
        (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
      ) ?? anchor.getBoundingClientRect()
    if (!innerWidth || !innerHeight || !box.width || !box.height) return end()
    const view = documentViewport()
    const link: HoverLink = {
      url: href,
      left: Math.max(0, (box.left - view.x) / view.width),
      top: Math.max(0, (box.top - view.y) / view.height),
      bottom: Math.min(1, (box.bottom - view.y) / view.height),
    }
    shown = true
    guard = new MutationObserver(() => {
      if (!anchor?.isConnected || anchor.href !== href) end()
    })
    guard.observe(anchor, { attributes: true, attributeFilter: ['href'] })
    for (let el = anchor.parentNode; el; el = el.parentNode) guard.observe(el, { childList: true })
    sendGuestMessage('summary-link', link)
  }

  window.addEventListener(
    'pointerover',
    (e) => {
      if (!e.isTrusted || e.buttons || e.pointerType === 'touch' || (!e.shiftKey && !supported)) return
      const node = e.composedPath().find((n): n is HTMLAnchorElement => n instanceof HTMLAnchorElement)
      if (
        !node ||
        node === anchor ||
        !node.href ||
        node.hasAttribute('download') ||
        !/^https?:$/.test(node.protocol) ||
        node.href.length > 8192 ||
        node.username ||
        node.password ||
        node.href.split('#')[0] === location.href.split('#')[0]
      )
        return
      // Shift must already be held on entry, including on multi-element links.
      if (e.relatedTarget instanceof Node && node.contains(e.relatedTarget)) return
      if (!e.shiftKey && !node.matches(supported) && !node.querySelector(supported)) return
      end()
      anchor = node
      href = node.href
    },
    options,
  )

  window.addEventListener(
    'pointermove',
    (e) => {
      if (!e.isTrusted || !anchor || shown || e.buttons) return
      if (pending && Math.hypot(e.clientX - x, e.clientY - y) < 3) return
      clearTimeout(timer)
      x = e.clientX
      y = e.clientY
      pending = true
      timer = window.setTimeout(ready, hoverDelay)
    },
    options,
  )
  window.addEventListener(
    'pointerout',
    (e) => {
      if (!e.isTrusted || !anchor) return
      if (!(e.relatedTarget instanceof Node && anchor.contains(e.relatedTarget))) end(false)
    },
    options,
  )
  const reset = (e: Event) => {
    if (e.isTrusted) end()
  }
  for (const type of ['pointerdown', 'pointercancel', 'scroll', 'resize', 'pagehide', 'keydown'])
    window.addEventListener(type, reset, options)
  window.visualViewport?.addEventListener('scroll', reset, options)
  window.visualViewport?.addEventListener('resize', reset, options)
  stop = () => {
    controller.abort()
    end()
  }
}
