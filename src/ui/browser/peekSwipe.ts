import { PeekSwipe, peekTransform } from '../../shared/peekSwipe'
import { canSwipe } from '../../shared/historySwipe'
import { get } from '../store'

// Only the unused page around a Peek is a grab surface. The card itself
// continues to scroll and navigate normally, and the rail keeps paging.
export function watchPeekSwipe(area: HTMLElement, id: string, close: () => Promise<void>) {
  const card = area.querySelector<HTMLElement>('.page-frame.visible.peek')
  const controls = area.querySelector<HTMLElement>('.peek-tools')
  if (!card || !controls) return
  const targets = [card, controls]
  let track: PeekSwipe | undefined
  let timer = 0,
    last = -Infinity,
    touching = false,
    coasting = false,
    waiting = false,
    stopped = false
  function reset() {
    const animate =
      get().data.settings.animations && !matchMedia('(prefers-reduced-motion: reduce)').matches
    for (const item of targets) {
      const transform = item.style.transform
      item.style.removeProperty('transform')
      if (animate && transform) {
        const settle = item.animate([{ transform }, { transform: 'none' }], {
          id: 'peek-settle',
          duration: 190,
          easing: 'cubic-bezier(.28,.55,.33,1)',
        })
        if (item === card)
          settle.onfinish = () => {
            if (!stopped && !track?.held) delete area.dataset.peekSwipe
          }
      } else delete area.dataset.peekSwipe
    }
  }
  function finish(cancel = false) {
    clearTimeout(timer)
    const current = track
    track = undefined
    if (!current?.held) return
    if (!cancel && current.closes && get().peek?.id === id) {
      waiting = true
      void close().finally(() => {
        waiting = false
        // A call or a beforeunload prompt can keep the card open.
        if (!stopped && get().peek?.id === id) reset()
      })
    } else reset()
  }
  function cancel() {
    finish(true)
    last = -Infinity
    touching = coasting = false
  }
  function wheel(e: WheelEvent) {
    if (!card || !controls || coasting || waiting || stopped) return
    const state = get()
    if (
      !canSwipe(e) ||
      state.sheet ||
      state.panel ||
      state.drag ||
      !state.focused ||
      state.library ||
      state.peek?.id !== id
    )
      return cancel()
    const now = performance.now()
    if (!touching && now - last > 185) {
      finish()
      last = -Infinity
    }
    if (!track) {
      if (waiting || now - last < 185) return
      if (!(e.target instanceof Element) || !e.target.closest('.peek-backdrop')) return
      track = new PeekSwipe()
    }
    last = now
    clearTimeout(timer)
    timer = window.setTimeout(() => finish(), touching ? 10000 : 86)
    if (!track.move(e.deltaX, e.deltaY)) return
    e.preventDefault()
    for (const item of targets) {
      for (const effect of item.getAnimations()) {
        if (effect.id === 'peek-open' || effect.id === 'peek-settle') effect.cancel()
      }
    }
    if (!state.data.settings.animations || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const pose = peekTransform(track.distance, card.offsetWidth, card.offsetHeight)
    area.dataset.peekSwipe = 'held'
    card.style.transform = pose.card
    controls.style.transform = pose.column
  }
  const off = window.arc.on('scrollPhase', (phase) => {
    if (phase === 'begin') {
      cancel()
      touching = true
    } else if (phase === 'cancel') cancel()
    else if (phase === 'stop') {
      coasting = touching = false
    } else {
      coasting = phase === 'momentum'
      touching = false
      finish()
    }
  })
  area.addEventListener('wheel', wheel, { passive: false })
  window.addEventListener('blur', cancel)
  window.addEventListener('pointerdown', cancel, true)
  return () => {
    stopped = true
    delete area.dataset.peekSwipe
    clearTimeout(timer)
    off()
    area.removeEventListener('wheel', wheel)
    window.removeEventListener('blur', cancel)
    window.removeEventListener('pointerdown', cancel, true)
    for (const item of targets) item.style.removeProperty('transform')
  }
}
