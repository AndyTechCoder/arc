// The auth window plays an 18.267 s silent loop. Each cut is in source
// frames at 30 fps. The two sidebar moves follow quite different curves.
export const period = 548
const closing = [153, 88, 58, 40, 27, 18, 12, 7, 4, 2, 1, 0]
const opening = [0, 6, 26, 51, 75, 95, 111, 123, 133, 140, 146, 149, 152, 153]
const swipe = [0, 0.035, 0.29, 0.49, 0.64, 0.75, 0.84, 0.9, 0.95, 0.98, 1]
const reverse = [1, 0.955, 0.77, 0.55, 0.39, 0.265, 0.172, 0.107, 0.053, 0.017, 0]

function series(f: number, start: number, values: number[]) {
  return values[Math.max(0, Math.min(values.length - 1, f - start))]
}

export function previewFrame(elapsed: number) {
  return Math.floor((elapsed * 30) / 1000) % period
}

// Never redraw identical frames. Pass the first changing frame to the
// scheduler so even the animation clock can sleep between movements.
export function nextFrame(f: number) {
  for (const [start, end] of [
    [47, 57],
    [86, 98],
    [163, 178],
    [229, 240],
    [266, 280],
    [338, 352],
    [394, 480],
    [512, 536],
  ]) {
    if (f < start) return start
    if (f < end) return f + 1
  }
  return period + 47
}

export function sidebarPosition(frame: number) {
  return (series(frame, 46, closing) + series(frame, 85, opening)) / 153
}

export function deskPosition(frame: number) {
  return frame < 250 ? series(frame, 229, swipe) : series(frame, 269, reverse)
}

export function paletteStep(f: number) {
  if (f < 393 || f >= 480) return 0
  if (f < 408) return (f - 393) / 3
  if (f < 416) return (f - 408) / 8
  if (f < 440) return 1 + (f - 416) / 12
  if (f < 455) return 3 + (f - 440) / 15
  return 4 + (f - 455) / 25
}

export const ramp = (frame: number, from: number, to: number) =>
  Math.max(0, Math.min(1, (frame - from) / (to - from)))
