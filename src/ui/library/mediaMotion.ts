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
