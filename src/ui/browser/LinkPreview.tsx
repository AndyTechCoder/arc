import { useLayoutEffect, useRef } from 'react'
import type { Events } from '../../shared/bridge'
import { previewText } from '../../shared/linkPreview'
import { webURL } from '../../shared/urls'
import { useUI } from '../store'

// A single link is under the pointer in a window. Pointer motion within
// that link should not commit an update to the whole workspace.
type LinkPoint = Events['linkPoint']
let point: LinkPoint | undefined
let pendingHit: { id: number; locate: (point?: LinkPoint) => void; timer: number } | undefined
let movedAt = 0

// An out-of-process frame can report its URL before the browser
// receives its first mouse move. Refine the frame watch once when
// the matching point arrives. Normal tracking remains in the shell.
export function watchLinkFrame(view: Electron.WebviewTag, generation: number) {
  const id = view.getWebContentsId()
  if (pendingHit && (pendingHit.id === id || generation)) {
    clearTimeout(pendingHit.timer)
    pendingHit = undefined
  }
  function locate(hit?: LinkPoint) {
    if (!view.isConnected) return
    const scale = hit && view.getZoomFactor()
    const cursor = hit && scale ? { x: hit.x / scale, y: hit.y / scale } : undefined
    void view.send('watch-link-frame', generation, cursor).catch(() => {})
  }
  if (!generation) return locate()
  const recent = point?.id === id && performance.now() - movedAt < 200 ? point : undefined
  locate(recent)
  pendingHit = {
    id,
    locate,
    timer: window.setTimeout(() => {
      pendingHit = undefined
    }, 250),
  }
}

let position: (() => void) | undefined
export function moveLinkPreview(next: LinkPoint) {
  point = next
  movedAt = performance.now()
  if (pendingHit?.id === next.id) {
    clearTimeout(pendingHit.timer)
    pendingHit.locate(next)
    pendingHit = undefined
  }
  position?.()
}

// Use the actual, laid-out system face. Its advances can differ from a
// canvas approximation, especially in the presence of the click hint.
function fit(text: HTMLElement, address: string, width: number) {
  const range = document.createRange()
  function fits(value: string) {
    text.textContent = value
    range.selectNodeContents(text)
    return range.getBoundingClientRect().width <= text.getBoundingClientRect().width
  }
  // HTTP URLs arrive serialized to ASCII. Bound the work on a page
  // with an extremely long query string before even laying it out.
  let high = Math.min(address.length, Math.ceil(width))
  if (address.length === high && fits(address)) return
  const shortened = (length: number) =>
    address.slice(0, Math.ceil(length / 2)) +
    '…' +
    address.slice(address.length - Math.floor(length / 2))
  let low = 0
  while (low < high) {
    const mid = Math.ceil((high + low) / 2)
    if (fits(shortened(mid))) low = mid
    else high = mid - 1
  }
  text.textContent = shortened(low)
}

function Capsule({
  guestId,
  url,
  address,
  suffix,
  leaving,
}: {
  guestId?: number
  url: string
  address: string
  suffix?: string
  leaving?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const hover = useRef({ url: '', since: 0 })
  useLayoutEffect(() => {
    const anchor = ref.current!
    const pill = anchor.querySelector<HTMLElement>('.status-pill')!
    const text = pill.querySelector('bdi')!
    const page = anchor.parentElement!.querySelector('webview')
    if (leaving) {
      // Freeze the capsule in place while it fades.
      hover.current.url = ''
      return
    }
    const now = performance.now()
    if (hover.current.url !== url) hover.current = { url, since: now }
    const remaining = hover.current.since + 940 - now
    let expanded = remaining <= 0 || !!suffix
    function place() {
      const area = anchor.getBoundingClientRect()
      const width = pill.getBoundingClientRect().width
      const surface = page?.getBoundingClientRect()
      let side = 'leading'
      if (point && point.id === guestId && surface) {
        const x = point.x + surface.x
        const y = point.y + surface.y
        // Test the original corner even after moving. Otherwise a
        // stationary pointer can toggle the capsule between corners.
        if (y >= area.top - 8 && x <= area.left + width + 8)
          side = x >= area.right - width - 8 ? 'above' : 'trailing'
      }
      if (anchor.dataset.side !== side) anchor.dataset.side = side
    }
    let previousWidth = -1
    function layout() {
      pill.toggleAttribute('data-expanded', expanded)
      const width = anchor.clientWidth
      if (width !== previousWidth || text.textContent !== address) fit(text, address, width)
      previousWidth = width
      place()
    }
    layout()
    position = place
    const resize = new ResizeObserver(() => {
      if (anchor.clientWidth !== previousWidth) layout()
    })
    resize.observe(anchor)
    const timer = expanded
      ? undefined
      : window.setTimeout(() => {
          expanded = true
          layout()
        }, remaining)
    return () => {
      clearTimeout(timer)
      resize.disconnect()
      if (position === place) position = undefined
    }
  }, [guestId, url, address, suffix, leaving])
  return (
    <div ref={ref} className="status-anchor" aria-hidden="true">
      <div className={'status-pill' + (leaving ? ' leaving' : '')}>
        {suffix && <span>Open </span>}
        <bdi className={suffix ? 'destination' : undefined} dir="ltr" />
        {suffix && <span>{' ' + suffix}</span>}
      </div>
    </div>
  )
}

export function LinkPreview({ id, peek, little }: { id: string; peek: boolean; little: boolean }) {
  const status = useUI((s) =>
    s.status?.pageId === id && !s.drag && !s.panel && !s.library ? s.status : undefined,
  )
  const keys = useUI((s) => {
    if (s.status?.pageId !== id) return
    return s.status.leaving ? s.status.leaving.keys : s.linkKeys
  })
  const guestId = useUI((s) => s.awake[id]?.guestId)
  const settings = useUI((s) => s.data.settings)
  if (!status) return null
  const url = webURL(status.url)
  if (!url) return null
  const label = previewText(url, keys, {
    optionLittle: settings.optionLittle,
    shiftPeek: settings.shiftPeek,
    peekPage: peek,
    little,
  })
  return <Capsule guestId={guestId} url={status.url} leaving={!!status.leaving} {...label} />
}
