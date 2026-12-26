import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { loadFrame, finishFrame, finishTime, pulsePeak, type LoadingFrame } from '../../shared/loading'
import type { GuestState } from '../store'

// Render directly into the two tiny layers. Animating this through the
// workspace store would make the sidebar and every guest rerender each frame.
export function LoadingBar({
  status,
  animations,
  lightInk,
}: {
  status: GuestState
  animations: boolean
  lightInk?: boolean
}) {
  const root = useRef<HTMLDivElement>(null)
  const last = useRef<LoadingFrame | undefined>(undefined)
  const started = status.loadStart
  const loading = status.loading && !status.elsewhere
  useLayoutEffect(() => {
    const el = root.current
    if (!el || (!loading && !last.current)) return
    const segment = el.querySelector('i')!
    let raf = 0
    const start = performance.now()
    const prior = last.current
    function paint(frame: LoadingFrame) {
      el!.style.width = frame.width.toFixed(2) + 'px'
      el!.style.setProperty('--track', String(frame.track))
      el!.style.clipPath = 'inset(' + frame.inset.toFixed(3) + 'px 0 round 2px)'
      segment.style.opacity = String(frame.segment)
      segment.style.clipPath =
        'inset(0 ' + (1 - frame.head) * 100 + '% 0 ' + frame.tail * 100 + '% round 2px)'
    }
    function draw() {
      const now = performance.now()
      if (loading) {
        last.current = loadFrame(animations ? now - (started ?? start) : pulsePeak)
        el!.dataset.phase = last.current.sweep === undefined ? 'waiting' : 'sweeping'
        paint(last.current)
      } else if (prior && animations && now - start < finishTime) {
        el!.dataset.phase = 'finishing'
        paint(finishFrame(prior, now - start))
      } else {
        el!.hidden = true
        last.current = undefined
        return
      }
      el!.hidden = false
      if (animations) raf = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [loading, started, animations])
  return (
    <div
      ref={root}
      style={
        lightInk === undefined
          ? undefined
          : ({ '--rgb': lightInk ? '255 255 255' : '0 0 0' } as CSSProperties)
      }
      className="load-track"
      role="progressbar"
      aria-label="Loading page"
      hidden
    >
      <i />
    </div>
  )
}
