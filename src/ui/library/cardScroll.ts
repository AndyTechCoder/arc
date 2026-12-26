import { springEasing } from '../../shared/spring'

const easing = springEasing(0.21, 1, 0.25)

// Keep fractional trackpad travel between events. Chromium rounds
// scrollLeft to a physical pixel and clamps it at either end.
export function cardScroll() {
  let deck: HTMLElement | undefined
  let offset = 0
  let idle = 0
  let spring: Animation | undefined
  function end() {
    clearTimeout(idle)
    if (!deck) return
    const translate = deck.style.translate
    deck.style.translate = ''
    if (translate && deck.isConnected) {
      spring = deck.animate([{ translate }, { translate: '0px' }], {
        duration: 250,
        easing,
        id: 'space-strip-return',
      })
    }
    deck = undefined
  }
  function stop() {
    clearTimeout(idle)
    if (deck) deck.style.translate = ''
    spring?.cancel()
    spring = deck = undefined
  }
  function move(node: HTMLElement, dx: number, elastic: boolean) {
    if (deck !== node) {
      stop()
      deck = node
      offset = deck.scrollLeft
    }
    const limit = deck.scrollWidth - deck.clientWidth
    offset += dx
    const left = Math.max(0, Math.min(offset, limit))
    deck.scrollLeft = left
    if (!elastic) offset = left
    const extra = offset - left
    // About 17 pt at 340 pt of excess travel. The strip alone moves.
    const stretch = (-42 * extra) / (500 + Math.abs(extra))
    deck.style.translate = stretch ? stretch + 'px' : ''
    clearTimeout(idle)
    idle = window.setTimeout(end, elastic ? 10000 : 175)
  }
  return { move, end, stop }
}
