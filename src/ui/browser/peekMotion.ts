import { get, liveViews, request, type Anchor } from '../store'
import type { ID } from '../../shared/types'

type Source = { rect: Anchor; image?: Promise<string | null> }

// Peek moves in window coordinates. Keep the guest at its final viewport
// throughout, otherwise responsive sites can reflow on every animation frame.
function origin(id: ID, area: DOMRect): Source {
  const state = get()
  const target = state.peekOrigins[id]
  if (target && !target.sourceId) return { rect: target.rect }
  const source = target?.sourceId ? liveViews.get(target.sourceId) : undefined
  if (source?.isConnected && target) {
    const box = source.getBoundingClientRect()
    const zoom = source.getZoomFactor()
    const rect = {
      x: Math.max(0, Math.round(target.rect.x * zoom)),
      y: Math.max(0, Math.round(target.rect.y * zoom)),
      width: Math.round(target.rect.width * zoom),
      height: Math.round(target.rect.height * zoom),
    }
    if (rect.width > 1 && rect.height > 1 && rect.x < box.width && rect.y < box.height) {
      rect.width = Math.min(rect.width, Math.floor(box.width - rect.x))
      rect.height = Math.min(rect.height, Math.floor(box.height - rect.y))
      return {
        rect: { ...rect, x: box.x + rect.x, y: box.y + rect.y },
        image: request('linkImage', { id: source.getWebContentsId(), rect }).catch(() => null),
      }
    }
  }
  return { rect: area }
}

// In the reference recording a 1400 × 1078 page behind Peek becomes
// 1382 × 1060, including the shadow. Scale the panes about a shared
// center to keep the split gaps and the live document viewports intact.
export function measureBackdrop(area: HTMLElement) {
  function measure() {
    const w = area.clientWidth,
      h = area.clientHeight
    if (!w || !h) return
    area.style.setProperty(
      '--peek-back-scale',
      Math.max(0.85, 1 - 18 / w) + ', ' + Math.max(0.85, 1 - 18 / h),
    )
    for (const el of area.querySelectorAll<HTMLElement>('.page-frame.visible:not(.peek)')) {
      el.style.setProperty(
        '--peek-back-origin',
        w / 2 - el.offsetLeft + 'px ' + (h / 2 - el.offsetTop) + 'px',
      )
    }
  }
  measure()
  const observer = new ResizeObserver(measure)
  observer.observe(area)
  return () => observer.disconnect()
}

function motionEnabled() {
  return get().data.settings.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Arc changes the website's viewport once, then moves each edge past its
// final position and back. Samples in points from the 44 Hz recording.
export function expandPeek(area: HTMLElement, id: ID) {
  if (!motionEnabled()) return
  const card = area.querySelector<HTMLElement>('.page-frame.visible.active')
  if (!card || card.dataset.page !== id) return
  for (const effect of card.getAnimations()) if (effect.id === 'peek-open') effect.cancel()
  const w = card.offsetWidth,
    h = card.offsetHeight
  if (!w || !h) return
  card.animate(
    [0, 3, 5, 7, 8, 9.5, 8, 6.5, 4.5, 2.5, 1, 0].map((v) => ({
      transform: 'scale(' + (1 + (v * 2) / w) + ', ' + (1 + (v * 2) / h) + ')',
    })),
    { id: 'peek-expand', duration: 249 },
  )
}

const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(t, 0)), 3)
const lerp = (a: number, b: number, value: number) => a + (b - a) * value

export async function animatePeek(id: ID, closing = false) {
  if (!motionEnabled()) return
  const card = document.querySelector<HTMLElement>('.page-frame.visible.peek')
  const buttons = document.querySelector<HTMLElement>('.peek-tools')
  if (!card || !buttons || card.dataset.page !== id || !card.parentElement) return
  const area = card.parentElement
  // If a swipe commits, take the visible frame as the start of the close.
  const from = closing ? card.getBoundingClientRect() : undefined
  const columnFrom = closing ? buttons.getBoundingClientRect() : undefined
  for (const el of [card, buttons]) {
    for (const run of el.getAnimations()) run.cancel()
    el.style.removeProperty('transform')
  }
  const columnRest = buttons.getBoundingClientRect()
  const box = card.getBoundingClientRect()
  if (!box.width || !box.height) return
  const { rect: link, image } = origin(id, area.getBoundingClientRect())
  const time = closing ? 160 : 222
  const frames: Keyframe[] = []
  const controls: Keyframe[] = []
  const pictures: Keyframe[] = []
  for (let step = 0; step <= 28; step++) {
    const t = step / 28
    const ms = t * time
    const u = closing ? (1 - t) ** 1.45 : easeOut(ms / 205)
    const v = closing ? u : easeOut((ms - 12) / 210)
    const cardStart = from ?? box
    const w = lerp(link.width, cardStart.width, u)
    const h = lerp(link.height, cardStart.height, v)
    const dx = lerp(link.x + link.width / 2, cardStart.x + cardStart.width / 2, u) - w / 2 - box.x
    const dy = lerp(link.y + link.height / 2, cardStart.y + cardStart.height / 2, u) - h / 2 - box.y
    const scale = Math.max(w / box.width, h / box.height, 0.001)
    const translate = 'translate3d(' + dx + 'px,' + dy + 'px,0)'
    const picture = closing ? Math.max(0, 1 - (time - ms) / 90) ** 1.5 : 1 - easeOut(ms / 75)
    frames.push({
      transform: translate + ' scale(' + scale + ')',
      clipPath:
        'inset(0 ' +
        Math.max(0, box.width - w / scale) +
        'px ' +
        Math.max(0, box.height - h / scale) +
        'px 0 round ' +
        8 / scale +
        'px)',
      opacity: closing ? 1 - picture : 0.2 + 0.8 * (1 - picture),
    })
    controls.push({
      transform:
        'translate3d(' +
        (columnFrom ? columnFrom.x - columnRest.x : dx + w - box.width + 13 * (scale - 1)) +
        'px,' +
        (columnFrom ? columnFrom.y - columnRest.y : dy + 7 * (scale - 1)) +
        'px,0) scale(' +
        (columnFrom ? columnFrom.height / columnRest.height : scale) +
        ')',
      opacity: closing ? Math.max(0, 1 - ms / 50) : Math.min(1, Math.max(0, (ms - 60) / 70)),
    })
    pictures.push({
      transform: translate + ' scale(' + w / box.width + ',' + h / box.height + ')',
      opacity: picture,
    })
  }
  const options: KeyframeAnimationOptions = {
    id: closing ? 'peek-close' : 'peek-open',
    duration: time,
    fill: closing ? 'forwards' : 'none',
  }
  const motion = card.animate(frames, options)
  const column = buttons.animate(controls, options)
  const fade = closing
    ? [...area.querySelectorAll('.page-frame.visible:not(.peek)')].map((el) =>
        el.animate(
          [
            { opacity: 0.28, transform: getComputedStyle(el).transform },
            { opacity: 1, transform: 'none' },
          ],
          {
            duration: 160,
            fill: 'forwards',
            easing: 'cubic-bezier(.33,1,.67,1)',
          },
        ),
      )
    : []
  let overlay: HTMLImageElement | undefined
  let finished = false
  void image?.then((url) => {
    if (!url || finished || get().peek?.id !== id || (!closing && Number(motion.currentTime) > 72))
      return
    const pic = document.createElement('img')
    pic.setAttribute('aria-hidden', 'true')
    pic.src = url
    pic.className = 'peek-picture'
    pic.style.cssText =
      'width:' +
      box.width +
      'px;height:' +
      box.height +
      'px;top:' +
      box.top +
      'px;left:' +
      box.left +
      'px'
    document.body.appendChild(pic)
    overlay = pic
    const fx = pic.animate(pictures, options)
    fx.currentTime = motion.currentTime
  })
  await motion.finished.catch(() => {})
  finished = true
  overlay?.remove()
  if (closing)
    requestAnimationFrame(() => {
      motion.cancel()
      column.cancel()
      for (const animation of fade) animation.cancel()
    })
}
