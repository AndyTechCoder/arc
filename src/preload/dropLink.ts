import { droppedLink, linkFormat } from '../shared/dropLinks'
import { documentViewport, visibleLink } from '../shared/pageViewport'
import { sendGuestMessage } from './guestMessage'

// Site drop targets own their data. If a link arrives from outside this
// document and the destination has no use for it, show it in a Peek
// instead of letting Chromium replace the reading page.
export function watchLinkDrops(available: () => boolean) {
  let local = false
  let ours = false
  function reset() {
    local = false
    ours = false
  }
  window.addEventListener(
    'dragstart',
    (e) => {
      if (!e.isTrusted) return
      local = true
      queueMicrotask(() => {
        if (e.defaultPrevented) reset()
      })
    },
    true,
  )
  window.addEventListener(
    'dragend',
    (e) => {
      if (e.isTrusted) reset()
    },
    true,
  )
  window.addEventListener(
    'dragleave',
    (e) => {
      if (e.isTrusted && !e.relatedTarget) ours = false
    },
    true,
  )
  const accepts = (e: DragEvent) => {
    const data = e.dataTransfer
    if (
      !e.isTrusted ||
      e.defaultPrevented ||
      local ||
      !available() ||
      !data ||
      data.types.includes('Files') ||
      e
        .composedPath()
        .some(
          (node) =>
            node instanceof HTMLElement &&
            (node.isContentEditable || node.matches('input, textarea, select')),
        )
    )
      return false
    const format = linkFormat(data)
    return format === 'text/uri-list' || format === 'text/x-moz-url'
  }
  window.addEventListener('dragover', (e) => {
    if (!e.isTrusted) return
    ours = accepts(e)
    if (!ours) return
    e.preventDefault()
    e.dataTransfer!.dropEffect = 'copy'
  })
  window.addEventListener('drop', (e) => {
    if (!e.isTrusted) return
    const active = ours && accepts(e)
    reset()
    if (!active) return
    e.preventDefault()
    const url = droppedLink(e.dataTransfer!)
    if (!url) return
    const rect = visibleLink(
      { x: e.clientX - 1, y: e.clientY - 1, width: 2, height: 2 },
      documentViewport(),
    )
    sendGuestMessage('link', { url, where: 'peek', rect })
  })
}
