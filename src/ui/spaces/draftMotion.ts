import { useLayoutEffect, useRef } from 'react'
import { dismiss, get } from '../store'
import { focusContent } from '../browser/navigation'
import {
  pageProgress,
  settleTarget,
  swipeSpeed,
  releaseSpeed,
  settledProgress,
} from '../../shared/paging'

// Keep the original column mounted during the draft. The root position
// drives both columns and the theme transition, including a reversed swipe.
export function useDraftMotion(swipe: number | undefined, blocked: boolean) {
  const sidebar = useRef<HTMLElement>(null)
  const close = useRef<() => void>(() => {})
  const locked = useRef(blocked)
  useLayoutEffect(() => {
    locked.current = blocked
  }, [blocked])
  useLayoutEffect(() => {
    const host = sidebar.current!
    const root = host.closest<HTMLElement>('.app')!
    let transition: Animation | undefined
    let closing = false
    let touching = false
    let momentum = false
    let timer = 0
    let pull: { points: number; speed: number; last: number; width: number } | undefined
    const key = '--draft-progress'
    const read = () => Number(getComputedStyle(root).getPropertyValue(key))
    function set(value: number) {
      root.style.setProperty(key, String(value))
    }
    function stop() {
      if (!transition) return
      transition.onfinish = null
      transition.cancel()
      transition = undefined
    }
    function animate(from: number, to: 0 | 1, duration: number) {
      stop()
      pull = undefined
      clearTimeout(timer)
      closing = to === 0
      function finished() {
        set(to)
        stop()
        root.removeAttribute('data-draft-motion')
        if (!to && get().panel?.kind === 'newSpace') {
          dismiss()
          focusContent()
        }
      }
      if (
        from === to ||
        !get().data.settings.animations ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        return finished()
      root.dataset.draftMotion = 'true'
      set(from)
      const frames = to
        ? Array.from({ length: 36 }, (_, frame) => ({
            [key]: String(settledProgress(from, to, 0, (290 * frame) / 35)),
          }))
        : [{ [key]: String(from) }, { [key]: '0' }]
      transition = root.animate(frames, {
        duration,
        fill: 'forwards',
        easing: to ? 'linear' : 'cubic-bezier(.22,.62,.4,1)',
      })
      transition.id = 'slide-space-form'
      transition.onfinish = finished
    }
    close.current = () => {
      if (!closing && !locked.current) animate(read(), 0, 100)
    }
    function release(forceCancel = false, lift?: number) {
      if (!pull) return
      const progress = pageProgress(pull.points, pull.width)
      const speed = releaseSpeed(pull.speed, (lift ?? pull.last) - pull.last)
      const leave = !locked.current && !forceCancel && settleTarget(progress, speed)
      animate(1 - progress, leave ? 0 : 1, leave ? 100 : 200)
    }
    function wheel(event: WheelEvent) {
      if (locked.current || closing || event.metaKey || event.ctrlKey || event.altKey) return
      const horizontal = event.shiftKey && !event.deltaX
      const x = horizontal ? event.deltaY : event.deltaX
      if (!x || (!horizontal && Math.abs(event.deltaY) > Math.abs(x))) return
      event.preventDefault()
      if (momentum) return
      const now = performance.now()
      const width = host.getBoundingClientRect().width
      const delta = -x * (event.deltaMode === 1 ? 10 : event.deltaMode === 2 ? width : 1)
      if (!pull) {
        if (delta <= 0) return
        const position = read()
        stop()
        pull = { points: (1 - position) * width, speed: 0, last: now - 42, width }
        root.dataset.draftMotion = 'true'
      }
      pull.speed = swipeSpeed(pull.speed, delta, now - pull.last, pull.width)
      pull.last = now
      pull.points += delta
      set(1 - pageProgress(pull.points, pull.width))
      clearTimeout(timer)
      timer = window.setTimeout(() => release(), touching ? 10000 : 82)
    }
    const end = window.arc.on('scrollPhase', (phase) => {
      touching = phase === 'begin'
      momentum = phase === 'momentum'
      if (phase === 'end' || phase === 'cancel' || momentum)
        release(phase === 'cancel', performance.now())
    })
    const cancel = () => release(true)
    host.addEventListener('wheel', wheel, { passive: false })
    window.addEventListener('pointerdown', cancel, true)
    window.addEventListener('blur', cancel)
    window.addEventListener('resize', cancel)
    // Start where the final overscroll frame left the outgoing column.
    animate(swipe ?? 0, 1, swipe === undefined ? 250 : 290)
    return () => {
      stop()
      end()
      clearTimeout(timer)
      host.removeEventListener('wheel', wheel)
      window.removeEventListener('pointerdown', cancel, true)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('resize', cancel)
      root.style.removeProperty(key)
      root.removeAttribute('data-draft-motion')
    }
  }, [swipe])
  return { sidebar, close: () => close.current() }
}
