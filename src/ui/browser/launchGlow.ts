// A cold launch has two independent passes. Both are one window tall
// with their brightest line in the middle. The second pass is clipped to
// the outer two points. Percentage transforms follow changes in frame size.
export function illuminateWindow(root: HTMLElement) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)')
  if (reduce.matches || root.matches('.reduce-motion') || root.querySelector('.intro, .launch-light'))
    return
  const surface = document.createElement('div')
  surface.className = 'launch-light'
  surface.setAttribute('aria-hidden', 'true')
  const band = document.createElement('div')
  const edge = document.createElement('div')
  const rim = document.createElement('div')
  edge.className = 'launch-edge'
  edge.append(rim)
  surface.append(band, edge)
  root.append(surface)
  performance.mark('arc-launch-glow')
  const sweep = (layer: HTMLElement, duration: number, delay = 0) =>
    layer.animate([{ transform: 'translateY(100%)' }, { transform: 'translateY(-100%)' }], {
      duration,
      delay,
      easing: 'ease-out',
      fill: 'both',
    })
  const lights = [sweep(band, 400), sweep(rim, 560, 30)]
  const cancel = () => lights.forEach((effect) => effect.cancel())
  reduce.addEventListener('change', cancel)
  void Promise.allSettled(lights.map((effect) => effect.finished)).then(() => {
    reduce.removeEventListener('change', cancel)
    surface.remove()
  })
}
