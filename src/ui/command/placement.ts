import { useLayoutEffect, useState, type CSSProperties } from 'react'
import type { Bar } from './useResults'

// The field keeps its origin as rows come and go. Sidebar clicks use a
// measured address width, while the developer panel tracks one page card.
export function usePlacement(placement: Bar['placement'], initial: string) {
  const [style, position] = useState<CSSProperties>()
  useLayoutEffect(() => {
    if (!placement) return
    const dev = placement === 'developer'
    const anchor = document.querySelector<HTMLElement>(
      dev ? '.page-frame.active.visible .dev-toolbar' : '.sidebar .address',
    )
    if (!anchor) return
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = '500 13px ' + getComputedStyle(anchor).fontFamily
    const natural = Math.min(610, Math.max(240, Math.ceil(ctx.measureText(initial).width) + 2)) + 110
    function measure() {
      const { x, y, width } = anchor!.getBoundingClientRect()
      position({
        top: y,
        left: Math.max(0, x),
        width: Math.min(dev ? width : natural, innerWidth - Math.max(0, x) - 6),
        maxHeight: innerHeight - y - 8,
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(anchor)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [placement, initial])
  return style
}
