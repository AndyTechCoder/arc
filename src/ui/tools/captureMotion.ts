import type { Box } from '../../shared/capture'
import { get } from '../store'

// The camera image and its tools travel as a single card. Coordinates
// refer to the actual lens in window points, including toolbar and split
// insets, not the bitmap's potentially much larger pixel dimensions.
export function captureMotion(card: HTMLDivElement, origin: Box) {
  const shade = card.parentElement!
  if (!get().data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const rest = card.getBoundingClientRect()
  const offset = (r: Box) =>
    `translate(${r.x - rest.x}px, ${r.y - rest.y}px) scale(${r.width / rest.width}, ${r.height / rest.height})`
  const dark = 'rgb(0 0 0 / 78%)'
  const clear = 'rgb(0 0 0 / 0%)'
  const animations = [
    card.animate([{ transform: offset(origin) }, { transform: offset(rest) }], {
      duration: 255,
      easing:
        'linear(0, .046 7%, .251 18%, .42 29%, .72 40%, .873 52%, .935 63%, .969 74%, .993 85%, 1)',
    }),
    shade.animate([{ backgroundColor: clear }, { backgroundColor: dark }], {
      duration: 230,
      easing: 'cubic-bezier(.21,.59,.27,1)',
    }),
  ]
  function cancel() {
    for (const animation of animations) animation.cancel()
    animations.length = 0
  }
  function leave(done: () => void) {
    const current = card.getBoundingClientRect()
    const backgroundColor = getComputedStyle(shade).backgroundColor
    cancel()
    const motion = card.animate([{ transform: offset(current) }, { transform: offset(origin) }], {
      duration: 255,
      easing: 'linear(0, .043 7%, .367 19%, .609 30%, .727 42%, .899 53%, .969 65%, .993 76%, 1)',
      fill: 'forwards',
    })
    animations.push(
      motion,
      shade.animate([{ backgroundColor }, { backgroundColor: clear }], {
        duration: 210,
        easing: 'ease-out',
        fill: 'forwards',
      }),
    )
    motion.onfinish = () => {
      if (card.isConnected) done()
    }
  }
  return { cancel, leave }
}
