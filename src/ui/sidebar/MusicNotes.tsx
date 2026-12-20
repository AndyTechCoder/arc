import { useLayoutEffect, useRef } from 'react'
import { musicRates, noteAges, noteLife, noteMotion } from '../../shared/musicNotes'

type Sprite = keyof typeof musicRates
const shapes: Record<Sprite, string> = {
  single:
    'M5.7.5h1.15c.13 1.25.94 1.94 1.98 2.77 1.49 1.17 1.48 2.83.47 4.17l-.65-.3c.45-1.3.05-2.19-1.52-2.76v4.9c0 1.9-2.59 2.91-4.19 2.12-1.85-.91-1.13-3.9 2.76-3.54Z',
  pair: 'M3.3 2 11.2.4v8.1c0 2.06-3.18 2.78-4.02 1.57-.82-1.09.19-2.82 2.61-2.65V3.35L4.69 4.4v5.51c0 1.71-3.06 2.78-4.05 1.52-.87-1.07.39-2.85 2.66-2.63Z',
}
const masks: Partial<Record<Sprite, string>> = {}

function sprite(name: Sprite) {
  const mask = masks[name]
  if (mask) return mask
  // Keep each mask at 12 source pixels. Its edges soften as it rises.
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 12
  canvas.getContext('2d')?.fill(new Path2D(shapes[name]))
  const image = 'url("' + canvas.toDataURL() + '")'
  masks[name] = image
  return image
}

function emit(root: HTMLElement, name: Sprite, age: number) {
  const node = document.createElement('i')
  node.dataset.note = name
  node.style.maskImage = sprite(name)
  root.append(node)
  const position = noteMotion()
  const frames = Array.from({ length: 9 }, (_, i) => {
    const { x, y, scale, opacity } = position((i * noteLife) / 8)
    return { transform: 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')', opacity }
  })
  const animation = node.animate(frames, {
    duration: noteLife * 1000,
    delay: -age * 1000,
    easing: 'linear',
  })
  animation.onfinish = () => node.remove()
}

function stream(root: HTMLElement, name: Sprite) {
  const rate = musicRates[name]
  const period = 1000 / rate
  const start = performance.now() - Math.random() * period
  let timer = 0
  let last = -1
  function update() {
    const elapsed = performance.now() - start
    const tick = Math.floor(elapsed / period)
    const ages = noteAges(rate, elapsed / 1000)
    // Seed the upward fan immediately. If the compositor slept, catch up
    // only the particles that can still be visible.
    const count = last < 0 ? ages.length : Math.min(ages.length, tick - last)
    for (let i = count - 1; i >= 0; i--) emit(root, name, ages[i])
    last = tick
    timer = window.setTimeout(update, Math.ceil((tick + 1) * period - elapsed))
  }
  update()
  return () => window.clearTimeout(timer)
}

export function MusicNotes() {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    const root = ref.current!
    let visible = true
    let cleanup: (() => void)[] = []
    const stop = () => {
      for (const clear of cleanup) clear()
      cleanup = []
      for (const anim of root.getAnimations({ subtree: true })) anim.cancel()
      root.replaceChildren()
    }
    const refresh = () => {
      if (!visible || document.hidden || !root.isConnected) return stop()
      if (!cleanup.length) cleanup = [stream(root, 'single'), stream(root, 'pair')]
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      refresh()
    })
    observer.observe(root)
    document.addEventListener('visibilitychange', refresh)
    refresh()
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', refresh)
      stop()
    }
  }, [])
  return <span className="music-particles" ref={ref} aria-hidden />
}
