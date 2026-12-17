import { useLayoutEffect, useRef } from 'react'
import { Stage } from '../tour/stage'
import { useSystemMotion } from '../tour/player'
import { useUI } from '../../store'
import { draw } from './draw'
import { pictures, type Images } from './pictures'
import { nextFrame, previewFrame } from './timeline'

export function BrowserDemo() {
  const ref = useRef<HTMLCanvasElement>(null)
  const system = useSystemMotion()
  const animated = useUI((s) => s.data.settings.animations) && system
  useLayoutEffect(() => {
    const canvas = ref.current!
    const c = canvas.getContext('2d', { alpha: false })
    const extra = document.createElement('canvas').getContext('2d', { alpha: false })
    if (!c || !extra) return
    canvas.style.visibility = 'hidden'
    const photos = {} as Images
    const loaders = Object.entries(pictures).map(([key, url]) => {
      const image = new Image()
      photos[key as keyof Images] = image
      image.src = url
      return image.decode()
    })
    const main = new Stage(c, photos)
    const next = new Stage(extra, photos)
    let live = true,
      started = false
    let origin = 0,
      pausedAt = 0,
      pending = 0,
      timer = 0
    function stop() {
      cancelAnimationFrame(pending)
      clearTimeout(timer)
    }
    function render() {
      stop()
      if (!live || !started || document.hidden) return
      const elapsed = performance.now() - origin
      // Reduce Motion gets the unobscured gallery instead of an autoplaying film.
      const f = animated ? previewFrame(elapsed) : 70
      draw(main, next, f, canvas.height / 464)
      if (canvas.style.visibility) canvas.style.visibility = ''
      if (!animated) return
      const delay = ((nextFrame(f) - f) * 1000) / 30 - (elapsed % (1000 / 30))
      timer = window.setTimeout(
        () => {
          pending = requestAnimationFrame(render)
        },
        Math.max(0, delay - 8),
      )
    }
    function visibility() {
      if (!started) return
      if (document.hidden) {
        stop()
        pausedAt = performance.now()
      } else {
        if (pausedAt) origin += performance.now() - pausedAt
        pausedAt = 0
        render()
      }
    }
    function resize() {
      if (!live || !started) return
      // The right edge is usually outside the window. Allocate only the
      // visible part, including at Retina scale.
      const ratio = Math.min(2, window.devicePixelRatio)
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio))
      const height = Math.max(1, Math.round(canvas.clientHeight * ratio))
      if (canvas.width !== width || canvas.height !== height || next.ctx.canvas.width !== width) {
        canvas.width = next.ctx.canvas.width = width
        canvas.height = next.ctx.canvas.height = height
      }
      render()
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('resize', resize)
    void Promise.allSettled([...loaders, document.fonts.ready]).then(() => {
      if (!live) return
      origin = performance.now()
      if (document.hidden) pausedAt = origin
      started = true
      resize()
    })
    return () => {
      live = false
      stop()
      observer.disconnect()
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('resize', resize)
    }
  }, [animated])
  return (
    <div className="browser-demo" aria-hidden="true">
      <canvas ref={ref} />
    </div>
  )
}
