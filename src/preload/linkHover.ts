import { ipcRenderer } from 'electron'
import { documentViewport } from '../shared/pageViewport'
import { linkIn, linkBounds, pageLink, type LinkElement } from './pageLink'
import { sendGuestMessage } from './guestMessage'
import { automaticPreview, hoverDelay, type HoverLink } from '../shared/hoverCard'

let nextWatch = 0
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
  let anchor: LinkElement | undefined
  let href = ''
  let timer = 0
  let x = 0,
    y = 0
  let pending = false
  let shown = 0
  let guard: MutationObserver | undefined

  function release() {
    guard?.disconnect()
    guard = undefined
    shown = 0
    anchor = undefined
  }
  const hidden = (_e: Electron.IpcRendererEvent, watch: number) => {
    if (shown && shown === watch) release()
  }
  ipcRenderer.on('summary-hidden', hidden)

  function end(immediate = true) {
    clearTimeout(timer)
    pending = false
    anchor = undefined
    if (shown) sendGuestMessage('summary-leave', immediate)
    // A pointer leaving the page can be entering the card. Keep observing
    // the source until the card closes, even when it covers the pointer.
    if (immediate) release()
  }
  function ready() {
    if (
      !anchor ||
      !anchor.isConnected ||
      !anchor.matches(':hover') ||
      pageLink(anchor)?.href !== href ||
      document.hidden ||
      document.fullscreenElement
    )
      return end()
    const { box, image } = linkBounds(anchor, x, y)
    if (!innerWidth || !innerHeight || !box.width || !box.height) return end()
    const view = documentViewport()
    const link: HoverLink = {
      watch: ++nextWatch,
      url: href,
      left: Math.max(0, (box.x - view.x) / view.width),
      top: Math.max(0, (box.y - view.y) / view.height),
      bottom: Math.min(1, (box.y + box.height - view.y) / view.height),
    }
    shown = link.watch
    const source = anchor
    guard = new MutationObserver((changes) => {
      if (
        !source.isConnected ||
        pageLink(source)?.href !== href ||
        (image && (!image.isConnected || changes.some((c) => c.type === 'attributes'))) ||
        source.hasAttribute('download')
      )
        end()
    })
    guard.observe(anchor, { attributes: true, attributeFilter: ['href', 'download', 'shape', 'coords'] })
    if (image) guard.observe(image, { attributes: true, attributeFilter: ['src', 'srcset', 'usemap'] })
    for (const node of [anchor, image]) {
      for (
        let el: Node | null = node?.parentNode ?? null;
        el;
        el = el instanceof ShadowRoot ? el.host : el.parentNode
      )
        guard.observe(el, { childList: true })
    }
    sendGuestMessage('summary-link', link)
  }

  window.addEventListener(
    'pointerover',
    (e) => {
      if (!e.isTrusted || e.buttons || e.pointerType === 'touch' || (!e.shiftKey && !supported)) return
      const link = linkIn(e)
      if (
        !link ||
        link.node === anchor ||
        !/^https?:$/.test(link.protocol) ||
        link.href.length > 8192 ||
        link.username ||
        link.password ||
        link.href.split('#')[0] === location.href.split('#')[0]
      )
        return
      const node = link.node
      // Shift must already be held on entry, including on multi-element links.
      if (e.relatedTarget instanceof Node && node.contains(e.relatedTarget)) return
      if (!e.shiftKey && !node.matches(supported) && !node.querySelector(supported)) return
      end()
      anchor = node
      href = link.href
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
    ipcRenderer.off('summary-hidden', hidden)
    controller.abort()
    end()
  }
}
