import { get, liveViews, request, type Anchor } from '../store'
import { peekAperture, peekClose, peekOpen, peekProgress } from '../../shared/peekMotion'
import { preparePeekClose } from './pageLayer'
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
    // The link belongs to the unscaled viewport. Invert the presentation
    // transform around the common center, even for the second pane of a
    // split or when Escape reverses a half-open card.
    const box = source.getBoundingClientRect()
    const centerX = area.left + area.width / 2
    const centerY = area.top + area.height / 2
    const frame = source.closest('.page-frame')
    const transform = frame && getComputedStyle(frame).transform
    const matrix = transform && transform !== 'none' ? new DOMMatrixReadOnly(transform) : undefined
    const x = centerX + (box.left - centerX) / (matrix?.a || 1)
    const y = centerY + (box.top - centerY) / (matrix?.d || 1)
    const zoom = source.getZoomFactor()
    const rect = {
      x: Math.max(0, Math.round(target.rect.x * zoom)),
      y: Math.max(0, Math.round(target.rect.y * zoom)),
      width: Math.round(target.rect.width * zoom),
      height: Math.round(target.rect.height * zoom),
    }
    if (
      rect.width > 1 &&
      rect.height > 1 &&
      rect.x < source.clientWidth &&
      rect.y < source.clientHeight
    ) {
      rect.width = Math.min(rect.width, source.clientWidth - rect.x)
      rect.height = Math.min(rect.height, source.clientHeight - rect.y)
      return {
        rect: { ...rect, x: x + rect.x, y: y + rect.y },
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

const lerp = (a: number, b: number, value: number) => a + (b - a) * value
const clamp = (v: number) => Math.max(0, Math.min(1, v))

const active = new WeakMap<HTMLElement, { stop: () => void; visible: () => Anchor }>()
const presenting = new WeakMap<HTMLElement, Animation>()
export function stopPeekMotion(area: HTMLElement) {
  active.get(area)?.stop()
}

export async function animatePeek(id: ID, closing = false) {
  if (!motionEnabled()) return
  const card = document.querySelector<HTMLElement>('.page-frame.visible.peek')
  const buttons = document.querySelector<HTMLElement>('.peek-tools')
  if (!card || !buttons || card.dataset.page !== id || !card.parentElement) return
  const area = card.parentElement
  const view = liveViews.get(id)
  if (closing && view?.hasAttribute('data-surface') && !active.has(area)) {
    const painted = preparePeekClose(view)
    card.setAttribute('data-peek-motion', 'preparing')
    await painted
    if (card.getAttribute('data-peek-motion') !== 'preparing') return
    card.removeAttribute('data-peek-motion')
    if (!card.isConnected || get().peek?.id !== id || !card.matches('.visible.peek') || !motionEnabled())
      return
  }
  const { rect: link, image } = origin(id, area.getBoundingClientRect())
  const timing = closing ? peekClose : peekOpen

  // A close may begin mid-open or during a swipe. The DOM rect includes
  // the clipped part of a scaled page, so remember the actual aperture.
  const previous = active.get(area)
  const from = closing ? (previous?.visible() ?? card.getBoundingClientRect()) : undefined
  const columnFrom = closing ? buttons.getBoundingClientRect() : undefined
  const columnAlpha = closing ? Number(getComputedStyle(buttons).opacity) : 0
  const owners = [...area.querySelectorAll<HTMLElement>('.page-frame.visible:not(.peek)')].map((el) => {
    const style = getComputedStyle(el)
    const m =
      style.transform === 'none' ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(style.transform)
    return { el, x: m.a, y: m.d, opacity: Number(style.opacity) }
  })
  previous?.stop()
  for (const el of [card, buttons]) {
    for (const run of el.getAnimations()) if (run.id === 'peek-settle') run.cancel()
    el.style.removeProperty('transform')
  }
  const columnRest = buttons.getBoundingClientRect()
  const box = card.getBoundingClientRect()
  if (!box.width || !box.height) return
  const start = from ?? box
  const rect = (progress: number) => peekAperture(link, start, closing ? 1 - progress : progress)
  const frames: Keyframe[] = []
  const controls: Keyframe[] = []
  const pictures: Keyframe[] = []
  const shadows: Keyframe[] = []
  for (const { offset, card: progress, tools, image: picture } of timing.frames) {
    const { x, y, width: w, height: h } = rect(progress)
    const dx = x - box.x,
      dy = y - box.y
    const scale = Math.max(w / box.width, h / box.height, 0.001)
    const translate = 'translate3d(' + dx + 'px,' + dy + 'px,0)'
    const open = clamp(closing ? 1 - progress : progress)
    const stretch = ' scale(' + w / box.width + ',' + h / box.height + ')'
    const rounding = 8 / scale + 'px'
    frames.push({
      offset,
      transform: translate + ' scale(' + scale + ')',
      clipPath:
        'inset(0 ' +
        Math.max(0, box.width - w / scale) +
        'px ' +
        Math.max(0, box.height - h / scale) +
        'px 0 round ' +
        rounding +
        ')',
      // Keep the website opaque beneath the returning link photograph.
      opacity: image ? (closing ? clamp(4 * (1 - picture)) : 1) : open,
    })
    controls.push({
      offset,
      transform:
        'translate3d(' +
        (columnFrom ? columnFrom.x - columnRest.x : dx + w - box.width + 13 * (scale - 1)) +
        'px,' +
        (columnFrom ? columnFrom.y - columnRest.y : dy + 7 * (scale - 1)) +
        'px,0) scale(' +
        (columnFrom ? columnFrom.height / columnRest.height : scale) +
        ')',
      opacity: closing ? columnAlpha * tools : tools,
    })
    const borderRadius = (8 * box.width) / w + 'px / ' + (8 * box.height) / h + 'px'
    pictures.push({ offset, borderRadius, transform: translate + stretch, opacity: picture })
    shadows.push({ offset, borderRadius, transform: translate + stretch, opacity: open * 0.3 })
  }
  const options: KeyframeAnimationOptions = {
    id: closing ? 'peek-close' : 'peek-open',
    duration: timing.duration,
    fill: closing ? 'forwards' : 'none',
  }
  const motion = card.animate(frames, options)
  // A native child view cannot follow the spring's clip. Even a paused
  // spring with a subpixel transform still owns the aperture.
  presenting.set(card, motion)
  card.setAttribute('data-peek-motion', '')
  const runs = [motion, buttons.animate(controls, options)]
  // The clip on the website also clips its box shadow. Draw the moving
  // shadow just underneath, in the exact bounds of the visible aperture.
  const shadow = document.createElement('div')
  shadow.className = 'peek-motion-shadow'
  shadow.setAttribute('aria-hidden', 'true')
  card.before(shadow)
  runs.push(shadow.animate(shadows, { ...options, id: 'peek-shadow' }))
  for (const { el, x, y, opacity } of owners) {
    runs.push(
      el.animate(
        timing.frames.map(({ offset, backdrop }) => {
          const u = closing ? 1 - backdrop : backdrop
          return {
            offset,
            opacity: clamp(lerp(1, opacity, u)),
            transform: 'scale(' + lerp(1, x, u) + ',' + lerp(1, y, u) + ')',
          }
        }),
        { ...options, id: closing ? 'peek-return' : 'peek-retreat' },
      ),
    )
  }

  let overlay: HTMLImageElement | undefined
  const stop = () => {
    if (active.get(area)?.stop !== stop) return
    active.delete(area)
    overlay?.remove()
    shadow.remove()
    for (const run of runs) run.cancel()
    const release = () => {
      if (presenting.get(card) !== motion) return
      presenting.delete(card)
      card.removeAttribute('data-peek-motion')
    }
    // Let the compositor receive the unclipped frame before restoring
    // native hit testing. A reversal may already own the same card.
    if (closing || !card.isConnected || get().peek?.id !== id) release()
    else requestAnimationFrame(release)
  }
  active.set(area, {
    stop,
    visible: () => rect(peekProgress(Number(motion.currentTime), closing).card),
  })
  void image?.then((url) => {
    if (
      !url ||
      active.get(area)?.stop !== stop ||
      get().peek?.id !== id ||
      (!closing && Number(motion.currentTime) > 115)
    )
      return
    const pic = document.createElement('img')
    pic.setAttribute('aria-hidden', 'true')
    pic.src = url
    pic.className = 'peek-picture'
    Object.assign(pic.style, {
      width: box.width + 'px',
      height: box.height + 'px',
      top: box.top + 'px',
      left: box.left + 'px',
    })
    document.body.appendChild(pic)
    overlay = pic
    const fx = pic.animate(pictures, { ...options, id: 'peek-link' })
    fx.currentTime = motion.currentTime
    runs.push(fx)
  })
  await motion.finished.catch(() => {})
  if (closing) requestAnimationFrame(stop)
  else stop()
}
