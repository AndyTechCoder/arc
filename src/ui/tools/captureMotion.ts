import type { Box } from '../../shared/capture'
import { get } from '../store'

// The camera image and its tools travel as a single card. Coordinates
// refer to the actual lens in window points, including toolbar and split
// insets, not the bitmap's potentially much larger pixel dimensions.
export function captureMotion(card: HTMLDivElement, origin: Box) {
  const shade = card.parentElement!
  if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  let rest = card.getBoundingClientRect()
  const offset = (r: Box) =>
    `translate(${r.x - rest.x}px, ${r.y - rest.y}px) scale(${r.width / rest.width}, ${r.height / rest.height})`
  const dark = getComputedStyle(shade).backgroundColor
  const clear = 'transparent'
  // Track the left edge in the 1× Capture recording. The dimming of a
  // stationary patch in the sidebar follows the very same progression.
  const opening = {
    duration: 220,
    easing:
      'linear(0, .055 5%, .245 18.182%, .43 31.36%, .84375 45.455%, .8828 58.86%, .9375 72.727%, .96875 86%, 1)',
  }
  const animations = [
    card.animate([{ transform: offset(origin) }, { transform: offset(rest) }], opening),
    shade.animate([{ backgroundColor: clear }, { backgroundColor: dark }], opening),
  ]
  function cancel() {
    for (const animation of animations) animation.cancel()
    animations.length = 0
  }
  function leave(done: () => void, target: Box) {
    const current = card.getBoundingClientRect()
    const backgroundColor = getComputedStyle(shade).backgroundColor
    cancel()
    // The card and lens can both have moved since the opening flight.
    rest = card.getBoundingClientRect()
    const closing: KeyframeAnimationOptions = {
      duration: 255,
      easing:
        'linear(0, .039 7%, .359 18.6%, .602 30.2%, .719 41.8%, .891 53.4%, .961 65%, .984 76.6%, .992 88.2%, 1)',
      fill: 'forwards',
    }
    const motion = card.animate([{ transform: offset(current) }, { transform: offset(target) }], closing)
    animations.push(motion, shade.animate([{ backgroundColor }, { backgroundColor: clear }], closing))
    motion.onfinish = () => {
      if (card.isConnected) done()
    }
  }
  return { cancel, leave }
}
