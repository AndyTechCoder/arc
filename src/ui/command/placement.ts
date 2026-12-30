import { useLayoutEffect, useState, type CSSProperties } from 'react'
import type { Bar } from './useResults'

// The field's top edge is 168.5 pt above the center, even with one match.
export const commandOffset = 168.5

// The field keeps its origin as rows come and go. Sidebar clicks use a
// measured address width, while the developer panel tracks one page card.
export function usePlacement(placement: Bar['placement'] | 'split' | 'pane', initial: string) {
  const [style, position] = useState<CSSProperties>()
  useLayoutEffect(() => {
    if (!placement) {
      position(undefined)
      return
    }
    const dev = placement === 'developer'
    const anchor = document.querySelector<HTMLElement>(
      placement === 'split'
        ? '.page-frame.pending'
        : placement === 'pane'
          ? '.page-frame.visible.active.split'
          : dev
            ? '.page-frame.active.visible .dev-toolbar'
            : '.sidebar .address',
    )
    if (!anchor) return
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.font = '500 13px ' + getComputedStyle(anchor).fontFamily
    const natural = Math.min(610, Math.max(240, Math.ceil(ctx.measureText(initial).width) + 2)) + 110
    function measure() {
      const { x, y, width, height } = anchor!.getBoundingClientRect()
      if (placement === 'split' || placement === 'pane') {
        // Anchor the entire five-row panel. Filtering it down to one match
        // must not pull the field away from the mouse or the selected pane.
        const span = Math.min(766, innerWidth - 44)
        const panel = Math.min(328, innerHeight - 40)
        const fit = (origin: number, room: number) => {
          const margin = Math.min(80, room / 2)
          return Math.min(room - margin, Math.max(margin, origin))
        }
        const left = fit(x + (width - span) / 2, innerWidth - span)
        const top = fit(y + height / 2 - commandOffset, innerHeight - panel)
        position({ left, top, width: span })
        return
      }
      position({
        // A floating sidebar is still translating when it first accepts
        // clicks. ResizeObserver alone would freeze the opening position.
        top: dev ? y : 'anchor(--sidebar-address top, ' + y + 'px)',
        left: dev ? Math.max(0, x) : 'max(0px, anchor(--sidebar-address left, ' + x + 'px))',
        width: dev ? Math.min(width, innerWidth - Math.max(0, x) - 6) : 'auto',
        maxWidth: dev ? undefined : natural,
        right: dev ? undefined : 6,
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
