// Keep the material cut out even while the website is in front. Moving
// the controls above it then needs no intervening opaque compositor frame.
const holes = new Map<HTMLElement, string>()
type Cutout = Electron.Rectangle & { radius: number; flatTop: boolean }
export function windowCutout(view: HTMLElement, bounds?: Cutout) {
  const app = document.querySelector<HTMLElement>('.app')
  if (!app) return
  if (!bounds) {
    if (!holes.delete(view)) return
    delete view.dataset.surface
  } else {
    const { x, y, width, height, radius: r, flatTop } = bounds
    const a = flatTop ? 0 : r
    const right = x + width,
      bottom = y + height
    holes.set(
      view,
      `M${x + a} ${y} H${right - a} Q${right} ${y} ${right} ${y + a} V${bottom - r} Q${right} ${bottom} ${right - r} ${bottom} H${x + r} Q${x} ${bottom} ${x} ${bottom - r} V${y + a} Q${x} ${y} ${x + a} ${y} Z`,
    )
    view.dataset.surface = ''
  }
  if (!holes.size) {
    app.style.removeProperty('--window-cutouts')
    app.removeAttribute('data-under')
    return
  }
  const path = `M0 0H${innerWidth} V${innerHeight} H0Z ` + [...holes.values()].join(' ')
  app.style.setProperty('--window-cutouts', 'path(evenodd,"' + path + '")')
  app.setAttribute('data-under', '')
}
