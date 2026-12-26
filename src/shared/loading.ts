import { spring } from './spring'

// Elapsed time belongs to the page and continues in the background.
// Presentation (the short completion animation) belongs to a window.
export const pulsePeak = 800
export const sweepAfter = 4 * pulsePeak
export const sweepPeriod = 1125
export const finishTime = 540
const travel = sweepPeriod / 3
const width = 128
const rest = 42.4
const peak = 0.71
const bright = spring(0.36, 1)
const spread = spring(0.72, 1)
const contract = spring(0.625, 1)
const clamp = (n: number) => Math.min(1, Math.max(0, n))

export type LoadingFrame = {
  width: number
  inset: number
  track: number
  segment: number
  head: number
  tail: number
  sweep?: number
}

// The segment moves at a fixed speed, even when the track under it is
// still growing or has started shrinking. Clip it at the moving edges.
function edges(ms: number, span: number) {
  const phase = ms % sweepPeriod
  const distance = width / (travel * span)
  return {
    sweep: ms,
    head: clamp(phase * distance),
    tail: clamp((phase - travel) * distance),
  }
}

export function loadFrame(ms: number): LoadingFrame {
  const elapsed = Math.max(0, ms)
  if (elapsed < sweepAfter) {
    const intensity = 0.5 - 0.5 * Math.cos((Math.PI * elapsed) / pulsePeak)
    return {
      width: rest + (48 - rest) * intensity,
      inset: 0.4 * (1 - intensity),
      track: peak * intensity,
      segment: 0,
      head: 0,
      tail: 0,
    }
  }
  const t = elapsed - sweepAfter
  const fraction = t >= sweepPeriod ? 1 : spread(t)[0]
  const span = rest + (width - rest) * fraction
  const strength = t >= sweepPeriod ? 1 : bright(t)[0]
  return {
    width: span,
    inset: 0.4 * (1 - strength),
    track: 0.2 * strength,
    segment: peak * fraction,
    ...edges(t, span),
  }
}

export function finishFrame(last: LoadingFrame, ms: number): LoadingFrame {
  const t = Math.max(0, ms)
  const lit = t >= finishTime ? 0 : 1 - bright(t)[0]
  // A short navigation fades from the point it reached in the pulse.
  // Flashing a full bar here would make even a cache hit conspicuous.
  if (last.sweep === undefined)
    return {
      ...last,
      width: rest + (last.width - rest) * lit,
      inset: 0.4 - (0.4 - last.inset) * lit,
      track: last.track * lit,
    }
  const target = Math.min(45, last.width)
  const span = target + (last.width - target) * (1 - contract(t)[0])
  const segment = t >= finishTime ? 0 : last.segment * (1 - spread(t)[0])
  return {
    width: span,
    inset: 0.4 - (0.4 - last.inset) * lit,
    track: peak * lit,
    segment,
    ...edges(last.sweep + t, span),
  }
}
