import { Component, type RefObject } from 'react'
import { settledProgress } from '../../shared/paging'
import type { Space } from '../../shared/types'

interface Props {
  deck: RefObject<HTMLDivElement | null>
  space: Space
  index: number
  motion: boolean
  lifting: boolean
}

// During a tab lift the rail starts at rest. In Arc's recorded hold
// the incoming heading had 121, 58, 14 and 6 px left after ~55, 90,
// 150 and 180 ms on a 244 px rail. Use the same response as a swipe
// with zero release velocity and sample both lists on one timeline.
const holdSlide = {
  duration: 290,
  easing:
    'linear(' +
    Array.from({ length: 36 }, (_, i) => +settledProgress(0, 1, 0, (290 * i) / 35).toFixed(6)).join(
      ',',
    ) +
    ')',
}
const clickSlide = { duration: 285, easing: 'cubic-bezier(.15,.78,.29,1)' }

const rows = '.space-page.outgoing > .space-list'
const favorites = ':scope > .favorites'
const reduced = matchMedia('(prefers-reduced-motion: reduce)')

// Capture just the rendered sidebar rows before React reuses them. A closed
// shadow keeps the departing copy out of tab queries, focus and drag targets.
// No live controls, page views, or subscriptions move into this layer.
function departure(deck: HTMLElement, changeProfile: boolean) {
  const sidebar = deck.closest<HTMLElement>('.sidebar')
  const app = sidebar?.closest<HTMLElement>('.app')
  const css = document.querySelector<HTMLLinkElement>('link[rel=stylesheet]')
  if (!sidebar || !app || !css) return
  const viewport = deck.getBoundingClientRect()
  const bounds = sidebar.getBoundingClientRect()
  const clip = document.createElement('div')
  clip.className = 'space-exit-window'
  clip.inert = true
  clip.setAttribute('aria-hidden', 'true')
  Object.assign(clip.style, {
    left: viewport.left - bounds.left + 'px',
    top: viewport.top - bounds.top + 'px',
    height: viewport.height + 'px',
    width: viewport.width + 'px',
  })
  const layer = document.createElement('div')
  layer.className = 'space-departure'
  clip.append(layer)
  const shadow = layer.attachShadow({ mode: 'closed' })
  const sheet = css.cloneNode() as HTMLLinkElement
  const palette = app.cloneNode() as HTMLElement
  const rail = sidebar.cloneNode() as HTMLElement
  palette.style.display = rail.style.display = 'contents'
  palette.classList.remove('space-mixing', 'space-dissolve')
  palette.classList.add('reduce-motion')
  palette.append(rail)
  shadow.append(sheet, palette)
  const offsets = new Map<HTMLElement, number>()
  for (const selector of changeProfile ? [favorites, rows] : [rows]) {
    const source = deck.querySelector<HTMLElement>(selector)
    if (!source) continue
    const box = source.getBoundingClientRect()
    if (!box.height || box.bottom <= viewport.top || box.top >= viewport.bottom) continue
    const image = source.cloneNode(true) as HTMLElement
    Object.assign(image.style, {
      position: 'absolute',
      margin: 0,
      left: (viewport.width - box.width) / 2 + 'px',
      top: box.top - viewport.top + 'px',
      width: box.width + 'px',
      height: box.height + 'px',
    })
    for (const field of image.querySelectorAll('input,textarea')) field.remove()
    const scroll = image.querySelector<HTMLElement>('.space-scroll')
    if (scroll) {
      image.setAttribute('data-departing', '')
      offsets.set(scroll, source.querySelector('.space-scroll')!.scrollTop)
    }
    rail.append(image)
  }
  return {
    clip,
    layer,
    present() {
      sidebar.append(clip)
      const restore = () => {
        if (!clip.isConnected) return
        for (const [view, y] of offsets) view.scrollTop = y
        layer.style.visibility = ''
      }
      if (sheet.sheet) restore()
      else {
        layer.style.visibility = 'hidden'
        sheet.addEventListener('load', restore, { once: true })
      }
    },
  }
}

interface Slide {
  delta: number
  changeProfile: boolean
  before: ReturnType<typeof departure>
}

export class SpaceMotion extends Component<Props, {}, Slide | null> {
  private stop?: () => void

  getSnapshotBeforeUpdate(previous: Props) {
    const { deck, space, index, motion } = this.props
    const view = deck.current
    if (
      !view ||
      previous.space.id === space.id ||
      index === previous.index ||
      !motion ||
      !previous.motion ||
      reduced.matches ||
      view.closest('[data-finished-swipe]')
    )
      return null
    const changeProfile = previous.space.profileId !== space.profileId
    return {
      delta: Math.sign(index - previous.index) * view.getBoundingClientRect().width,
      changeProfile,
      before: departure(view, changeProfile),
    }
  }

  componentDidUpdate(previous: Props, _state: {}, slide?: Slide | null) {
    if (previous.space.id === this.props.space.id && this.props.motion) return
    this.stop?.()
    const deck = this.props.deck.current
    const list = deck?.querySelector<HTMLElement>(rows)
    if (!slide || !deck || !list) return
    const { delta, changeProfile, before } = slide
    before?.present()
    const motion: Animation[] = []
    const timing = this.props.lifting || previous.lifting ? holdSlide : clickSlide
    function move(node: HTMLElement, start: number, end: number, id: string) {
      const animation = node.animate(
        [start, end].map((x) => ({ transform: 'translateX(' + x + 'px)' })),
        timing,
      )
      animation.id = id
      motion.push(animation)
      return animation
    }
    // A row's right edge can be the only part in view. Keep the hover
    // archive button out of the hit area until the slide has landed.
    list.setAttribute('data-arriving', '')
    const arrival = move(list, delta, 0, 'space-arrival')
    const tray = changeProfile && deck.querySelector<HTMLElement>(favorites)
    if (tray) move(tray, delta, 0, 'space-favorites')
    if (before) move(before.layer, 0, -delta, 'space-departure')
    this.stop = arrival.onfinish = () => {
      this.stop = undefined
      arrival.onfinish = null
      for (const animation of motion) animation.cancel()
      before?.clip.remove()
      list.removeAttribute('data-arriving')
    }
  }

  componentWillUnmount() {
    this.stop?.()
  }

  render() {
    return null
  }
}
