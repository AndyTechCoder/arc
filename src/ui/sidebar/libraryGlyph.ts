import type { TransitionEvent } from 'react'
import { get } from '../store'

const starts = new WeakMap<Element, number>()

// Let CSS run the spring from the current pose, including when the
// pointer doubles back. Separate shape tracks play once per crossing.
export function playLibraryGlyph(event: TransitionEvent<HTMLButtonElement>) {
  // React normalizes propertyName for transitionend only. The browser's
  // transitionrun event carries it at the start of the motion.
  if (
    !(event.target as Element).matches('.library-star') ||
    event.nativeEvent.propertyName !== 'transform'
  )
    return
  if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const button = event.currentTarget
  const pieces = button.querySelector('.library-pieces')
  const dot = button.querySelector('.library-dot circle')
  const triangle = button.querySelector('.library-triangle path')
  if (!pieces || !dot || !triangle) return

  const now = performance.now()
  const entering = button.matches(':hover,:focus-visible')
  const elapsed = now - (starts.get(button) ?? -Infinity)
  if (entering) starts.set(button, now)
  else starts.delete(button)
  const alpha = Number(getComputedStyle(pieces).opacity)
  const dotAlpha = Number(getComputedStyle(dot).opacity)
  const triangleAlpha = Number(getComputedStyle(triangle).opacity)
  const scale = Number.parseFloat(getComputedStyle(triangle).scale) || 1
  for (const part of [pieces, dot, triangle]) for (const a of part.getAnimations()) a.cancel()

  if (!entering && elapsed < 800) {
    // Brief holds leave the shapes dim until the original highlight would
    // have finished. The box and the button's own fill remain independent.
    const hold = Math.max(38, 800 - elapsed)
    const duration = hold + 70
    pieces.animate(
      [
        { opacity: alpha },
        { opacity: 0.56, offset: Math.min(38, hold) / duration },
        { opacity: 0.56, offset: hold / duration },
        { opacity: 1 },
      ],
      { duration, id: 'library-dip' },
    )
  } else if (alpha < 1) {
    pieces.animate([{ opacity: alpha }, { opacity: 1 }], { duration: 80, id: 'library-relight' })
  }

  dot.animate(
    [
      { opacity: dotAlpha },
      { opacity: 0, offset: 0.29 },
      { opacity: 0, offset: 0.65 },
      { opacity: 1, offset: 0.84 },
      { opacity: 1 },
    ],
    { duration: 440, id: 'library-dot' },
  )
  triangle.animate(
    [
      { scale, opacity: triangleAlpha },
      { scale: 0.51, opacity: 0, offset: 0.35 },
      { scale: 1.4, opacity: 0, offset: 0.37 },
      { scale: 1.19, opacity: 1, offset: 0.5 },
      { scale: 1, opacity: 1 },
    ],
    { duration: 440, id: 'library-triangle' },
  )
}
