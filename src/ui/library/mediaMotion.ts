import { spring } from '../../shared/spring'
import { get } from '../store'

// The shade and the outside edge move together, with a faster return.
// Normalize the last fraction of travel so returning to a distant
// thumbnail never finishes with a several-point jump.
function previewTiming(duration: number, frequency: number) {
  const step = spring((2 * Math.PI) / frequency, 1)
  const steps = Math.ceil(duration / 4)
  const total = step(duration)[0]
  const stops = Array.from({ length: steps + 1 }, (_, i) =>
    Number((step((duration * i) / steps)[0] / total).toFixed(6)),
  )
  return { duration, easing: 'linear(' + stops.join(',') + ')' }
}
const openTiming = previewTiming(210, 38)
const closeTiming = previewTiming(160, 45)

export function animateMedia(
  panel: HTMLElement,
  tile: HTMLButtonElement | null,
  closing: boolean,
  done?: () => void,
) {
  const cover = panel.parentElement!
  // An early Escape should reverse from the current presentation, even if
  // the opening animation has barely started. Read before removing effects.
  const old = getComputedStyle(panel)
  const current = { transform: old.transform, '--media-reveal': old.getPropertyValue('--media-reveal') }
  const shade = getComputedStyle(cover).backgroundColor
  for (const a of [...panel.getAnimations(), ...cover.getAnimations()]) {
    if (a.id.startsWith('media-preview-')) {
      a.onfinish = null
      a.cancel()
    }
  }
  const reduce = !get().data.settings.animations || matchMedia('(prefers-reduced-motion:reduce)').matches
  if (!tile?.isConnected || reduce) {
    done?.()
    return
  }
  const art = tile.querySelector<HTMLElement>('img,video')
  const settled = panel.getBoundingClientRect()
  const thumb = art?.getBoundingClientRect()
  const slot = tile.querySelector('.archive-image')?.getBoundingClientRect()
  const target =
    slot ?? (thumb && thumb.width > 8 && thumb.height > 8 ? thumb : tile.getBoundingClientRect())
  const x = target.x + target.width / 2 - settled.x - settled.width / 2
  let y = target.y + target.height / 2 - settled.y - settled.height / 2
  let sx = target.width / settled.width
  let sy = target.height / settled.height
  const body = panel.querySelector<HTMLElement>(':scope > div')
  if (slot && body) {
    // The Downloads slot is square but the photo is aspect-fit. Center
    // the picture (below the toolbar) on it and scale uniformly. The
    // full image can still be decoding when the thumbnail is clicked.
    const picture = panel.querySelector<HTMLImageElement>('img:not(.blurred)')
    const source = picture?.naturalHeight ? picture : art
    const ratio =
      source instanceof HTMLImageElement && source.naturalHeight
        ? source.naturalWidth / source.naturalHeight
        : 1
    const bounds = body.getBoundingClientRect()
    const style = getComputedStyle(body)
    const w = Math.max(1, bounds.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
    const h = Math.max(1, bounds.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom))
    const scale = Math.min(slot.width / Math.min(w, h * ratio), slot.height / Math.min(h, w / ratio))
    sx = sy = scale
    y -= scale * (bounds.y + bounds.height / 2 - settled.y - settled.height / 2)
  }
  const small = {
    transform: 'translate(' + x + 'px,' + y + 'px) scale(' + sx + ',' + sy + ')',
    '--media-reveal': '0',
  }
  const timing: KeyframeAnimationOptions = {
    ...(closing ? closeTiming : openTiming),
    fill: closing ? 'forwards' : 'none',
  }
  // On macOS, sampling a backdrop through a shrinking transform can
  // repeat pixels from the thumbnail above the picture. Keep the
  // photo's own blurred copy and sample the page only at rest.
  const path = closing ? [current, small] : [small, { transform: 'none', '--media-reveal': '1' }]
  const movement = panel.animate(
    path.map((frame) => ({ ...frame, backdropFilter: 'none' })),
    timing,
  )
  movement.id = closing ? 'media-preview-return' : 'media-preview-open'
  const dim = cover.animate(
    (closing ? [shade, 'transparent'] : ['transparent', shade]).map((backgroundColor) => ({
      backgroundColor,
    })),
    timing,
  )
  dim.id = 'media-preview-shade'
  if (done) movement.onfinish = done
  return () => {
    movement.onfinish = null
    movement.cancel()
    dim.cancel()
  }
}

// During a horizontal swipe Arc tracks the thumbnail under the pointer in
// the open Library. The rail can move beyond that point without turning
// off its highlight or briefly enlarging the other column.
export function holdMediaHover(library: HTMLElement, { clientX, clientY }: WheelEvent) {
  let held: Element | undefined
  function target() {
    const x = clientX + library.getBoundingClientRect().left
    for (const selector of ['.rail-controls', '.collection-grid']) {
      const group = library.querySelector(selector)
      if (!group) continue
      const bounds = (group.closest('.library-scroll') ?? group).getBoundingClientRect()
      if (clientY < bounds.top || clientY >= bounds.bottom || x < bounds.left || x >= bounds.right)
        continue
      for (const tile of group.children) {
        const box = tile.getBoundingClientRect()
        if (box.top > clientY) break
        if (clientY < box.bottom && x >= box.left && x < box.right) return tile
      }
    }
    return undefined
  }
  function locate() {
    const next = target()
    if (held === next) return
    held?.removeAttribute('data-held')
    held = next
    held?.setAttribute('data-held', '')
  }
  function moved(e: PointerEvent) {
    if (e.clientX !== clientX || e.clientY !== clientY) clear()
  }
  function clear() {
    observer.disconnect()
    window.removeEventListener('pointermove', moved, true)
    library.removeAttribute('data-holding')
    held?.removeAttribute('data-held')
  }
  // The files arrive asynchronously on a reveal from the sidebar.
  const observer = new MutationObserver(locate)
  observer.observe(library, { childList: true, subtree: true })
  window.addEventListener('pointermove', moved, true)
  locate()
  library.setAttribute('data-holding', '')
  return clear
}
