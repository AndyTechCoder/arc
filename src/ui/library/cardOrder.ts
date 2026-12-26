import { flushSync } from 'react-dom'
import { springEasing } from '../../shared/spring'
import { moveSpaceAt } from '../spaces/Spaces'
import { get } from '../store'

const settle = 'space-card-settle'
const easing = springEasing(0.26, 1, 0.3)

// Use the unmoving slots under the pointer. Hit testing the translated cards
// would immediately reverse a swap as the neighbouring card filled the gap.
export function liftSpace(deck: HTMLElement, card: HTMLElement) {
  const cards = [...deck.querySelectorAll<HTMLElement>(':scope > .manager-card')]
  for (const node of cards) for (const a of node.getAnimations()) if (a.id === settle) a.cancel()
  const origin = cards.indexOf(card)
  const box = card.getBoundingClientRect()
  const gap = parseFloat(getComputedStyle(deck).columnGap)
  const pitch = box.width + gap
  const first = box.left + deck.scrollLeft - origin * pitch
  let slot = origin

  function valid() {
    const { data, library } = get()
    return (
      library === 'spaces' &&
      data.spaces.length === cards.length &&
      cards.every((node, i) => node.isConnected && node.dataset.id === data.spaces[i].id)
    )
  }

  function propose(x: number, y: number) {
    const rect = deck.getBoundingClientRect()
    const inside = x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom
    const to = inside ? Math.floor((x + deck.scrollLeft - first + gap / 2) / pitch) : origin
    const next = Math.max(0, Math.min(to, cards.length - 1))
    if (slot !== next) {
      slot = next
      for (const [i, node] of cards.entries()) {
        const shift = i > origin && i <= slot ? -pitch : i < origin && i >= slot ? pitch : 0
        node.style.translate = shift ? shift + 'px' : ''
      }
    }
    if (slot === origin) return
    return {
      node: cards[slot],
      mark: slot > origin ? ('right' as const) : ('left' as const),
      destination: slot,
    }
  }

  function finish(preview: HTMLElement, commit: boolean) {
    const ready = valid()
    const motion =
      ready && get().data.settings.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const before = motion
      ? cards.map((node) => (node === card ? preview : node).getBoundingClientRect())
      : []
    deck.classList.remove('lifting')
    for (const node of cards) node.style.translate = ''
    if (commit && ready && slot !== origin) flushSync(() => moveSpaceAt(card.dataset.id!, slot))
    // The card itself glides the remaining distance after the drop. When
    // cancelled or released mid-swap its neighbours can still be in flight.
    for (const [i, start] of before.entries()) {
      const node = cards[i]
      const end = node.getBoundingClientRect()
      const x = start.left - end.left
      const y = start.top - end.top
      if (x === 0 && y === 0 && start.width === end.width) continue
      const moving = node === card
      const translate = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + start.width / end.width + ')'
      node.animate(
        [
          {
            transformOrigin: '0 0',
            transform: translate,
            opacity: moving ? 0.9 : 1,
            zIndex: moving ? 2 : 1,
          },
          { transformOrigin: '0 0', transform: 'none', opacity: 1, zIndex: moving ? 2 : 1 },
        ],
        { id: settle, duration: moving ? 300 : 180, easing },
      )
    }
  }

  return { propose, finish, valid, scale: Math.min(1, 200 / box.height) }
}
