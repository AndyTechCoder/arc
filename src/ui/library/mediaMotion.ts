import { get } from '../store'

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
  const current = { transform: old.transform, opacity: old.opacity }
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
  const target = thumb && thumb.width > 8 && thumb.height > 8 ? thumb : tile.getBoundingClientRect()
  const x = target.x + target.width / 2 - settled.x - settled.width / 2
  const y = target.y + target.height / 2 - settled.y - settled.height / 2
  const small = {
    transform:
      'translate(' +
      x +
      'px,' +
      y +
      'px) scale(' +
      target.width / settled.width +
      ',' +
      target.height / settled.height +
      ')',
    opacity: 0.27,
  }
  const timing: KeyframeAnimationOptions = {
    duration: closing ? 160 : 210,
    easing: closing ? 'cubic-bezier(.42,.05,.68,1)' : 'cubic-bezier(.2,.8,.23,1)',
    fill: closing ? 'forwards' : 'none',
  }
  const movement = panel.animate(
    closing ? [current, small] : [small, { transform: 'none', opacity: 1 }],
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
