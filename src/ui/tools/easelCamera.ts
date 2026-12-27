import { useLayoutEffect, useRef, useState } from 'react'
import { easelWidth, easelHeight, type Frame, type Point } from '../../shared/easel'

export function useEaselCamera(items: Frame[]) {
  const surface = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [size, resize] = useState({ width: easelWidth, height: 600 })
  const [zoomed, changeLevel] = useState({ level: 1, x: 0, y: 0 })
  const { level } = zoomed
  const [scroll, move] = useState({ x: 0, y: 0 })
  const scale = (level * size.width) / easelWidth
  const gutter = (factor: number) => Math.max(0, (size.width * (1 - factor)) / 2)
  const padding = gutter(level)
  const offset = { x: padding - scroll.x, y: -scroll.y }
  const view = { ...size, scale, offset }
  const bottom = items.reduce((v, o) => Math.max(v, o.y + o.height + 180), easelHeight)
  const right = items.reduce((v, o) => Math.max(v, o.x + o.width), easelWidth)
  const paper = {
    width: Math.max(size.width, right * scale + padding),
    height: Math.max(size.height, bottom * scale),
  }
  function updateScroll() {
    const el = surface.current
    if (el) move({ x: el.scrollLeft, y: el.scrollTop })
  }
  useLayoutEffect(() => {
    const el = surface.current!
    const measure = () =>
      resize({ width: Math.max(1, el.clientWidth), height: Math.max(1, el.clientHeight) })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  function screenPoint(e: { clientX: number; clientY: number }) {
    const rect = surface.current!.getBoundingClientRect()
    return { x: e.clientX - rect.x, y: e.clientY - rect.y }
  }
  function world(p: Point) {
    return { x: (p.x - offset.x) / scale, y: (p.y - offset.y) / scale }
  }
  const center = () => world({ x: size.width * 0.5, y: size.height * 0.5 })
  function zoom(amount: number, anchor: Point = { x: size.width * 0.5, y: size.height * 0.5 }) {
    const el = surface.current
    if (!el) return
    const visible = { x: el.scrollLeft, y: el.scrollTop }
    changeLevel((before) => {
      const next = amount ? Math.min(4, Math.max(0.2, before.level * amount)) : 1
      if (next === before.level) return before
      // The first sample sees any native scroll that hasn't reached React.
      // Later samples in this frame build on the last projected viewport.
      const start = before === zoomed ? visible : before
      const ratio = next / before.level
      const x = (start.x + anchor.x - gutter(before.level)) * ratio + gutter(next) - anchor.x
      const y = (start.y + anchor.y) * ratio - anchor.y
      const factor = (next * size.width) / easelWidth
      return {
        level: next,
        x: Math.max(0, Math.min(x, right * factor + gutter(next) - size.width)),
        y: Math.max(0, Math.min(y, bottom * factor - size.height)),
      }
    })
  }
  useLayoutEffect(() => {
    surface.current?.scrollTo(zoomed.x, zoomed.y)
    updateScroll()
  }, [zoomed])
  useLayoutEffect(() => {
    const scrollPane = surface.current!
    function wheel(e: WheelEvent) {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      // Zoom out like ⌘−, preserving the center of the current view.
      // Only a pinch into the page follows the pointer.
      if (e.deltaY) zoom(Math.exp(-e.deltaY * 0.003), e.deltaY < 0 ? screenPoint(e) : undefined)
    }
    scrollPane.addEventListener('wheel', wheel, { passive: false })
    return () => scrollPane.removeEventListener('wheel', wheel)
  })
  function reveal(frame: Frame) {
    requestAnimationFrame(() => {
      const el = surface.current
      if (!el) return
      const x = padding + frame.x * scale,
        y = frame.y * scale
      const end = x + frame.width * scale,
        bottom = y + frame.height * scale
      el.scrollTo({
        left:
          x < el.scrollLeft
            ? x - 45
            : end > el.scrollLeft + size.width
              ? end - size.width + 30
              : el.scrollLeft,
        top:
          y < el.scrollTop
            ? y - 44
            : bottom > el.scrollTop + size.height - 68
              ? bottom - size.height + 85
              : el.scrollTop,
      })
    })
  }
  return {
    canvas,
    surface,
    view,
    level,
    paper,
    zoom,
    updateScroll,
    reveal,
    center,
    screenPoint,
    point: (e: { clientX: number; clientY: number }) => world(screenPoint(e)),
  }
}
