import { useLayoutEffect, useRef, type RefObject } from 'react'
import { paneGap, paneLengths } from '../../shared/splitLayout'
import type { SplitDrop } from '../../shared/splitDrop'
import type { Tab } from '../../shared/types'

type Box = { left: number; top: number; width: number; height: number }
type Preview = {
  key: string
  tab: string
  rects: Map<HTMLElement, Box>
  effects: Map<HTMLElement, Animation>
  cancel: () => void
}

function pixels(box: Box) {
  return {
    left: box.left + 'px',
    top: box.top + 'px',
    width: box.width + 'px',
    height: box.height + 'px',
  }
}

function resting(tab: Tab, width: number, height: number) {
  const horizontal = tab.axis === 'horizontal'
  const lengths = paneLengths(tab.weights, tab.axis, horizontal ? width : height, devicePixelRatio)
  let start = 0
  return lengths.map((length) => {
    const rect = horizontal
      ? { left: start, top: 0, width: length, height }
      : { left: 0, top: start, width, height: length }
    start += length + paneGap
    return rect
  })
}

// The inline values are the snapped endpoints laid out by Panes. Reading
// computed styles here would instead return the previous animation's frame.
function destination(node: HTMLElement, width: number, height: number): Box {
  const style = node.style
  return {
    left: parseFloat(style.left) || 0,
    top: parseFloat(style.top) || 0,
    width: style.width ? parseFloat(style.width) : width,
    height: style.height ? parseFloat(style.height) : height,
  }
}

export function useSplitPreview(
  surface: RefObject<HTMLElement | null>,
  tab: Tab | undefined | null,
  drop: SplitDrop | undefined,
  extent: number,
  enabled: boolean,
) {
  const last = useRef<Preview | undefined>(undefined)
  useLayoutEffect(() => () => last.current?.cancel(), [])
  const insertion = drop?.surface === 'pane' && drop.kind === 'insert' ? drop : undefined
  useLayoutEffect(() => {
    const area = surface.current
    let previous = last.current
    if (!previous && !insertion) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    if (!area || !enabled || !tab || motion.matches) return previous?.cancel()

    // A selected row can reveal the previous tab as the drop target.
    // Always start from that tab's own pane proportions, even if hidden.
    const identity = JSON.stringify([tab.id, tab.axis, tab.pages.map((p) => p.id), tab.weights])
    if (previous && previous.tab !== identity) {
      previous.cancel()
      previous = undefined
      if (!insertion) return
    }
    const width = area.clientWidth
    const height = area.clientHeight
    const vertical = (insertion?.axis ?? tab.axis) === 'vertical'
    // Let the layout effect that measures the axis commit its new extent first.
    if ((insertion || tab.pages.length > 1) && extent !== (vertical ? height : width)) return
    const key = JSON.stringify([insertion?.index, insertion?.count, vertical, width, height])
    if (previous?.key === key) return
    const nodes = [...area.querySelectorAll<HTMLElement>(':scope > .page-frame.visible:not(.peek)')]
    const frames = tab.pages.map((p) => nodes.find((node) => node.dataset.page === p.id))
    const base = resting(tab, width, height)
    const bounds = area.getBoundingClientRect()
    function origin(node: HTMLElement, fallback: Box): Box {
      const current = previous?.effects.get(node)
      if (current && (current.playState === 'running' || current.playState === 'paused')) {
        const rect = node.getBoundingClientRect()
        return {
          left: rect.left - bounds.left,
          top: rect.top - bounds.top,
          width: rect.width,
          height: rect.height,
        }
      }
      return previous?.rects.get(node) ?? fallback
    }
    const sources = frames.map((node, i) => (node ? origin(node, base[i]) : base[i]))
    previous?.cancel()

    // Keep an explicit end frame. If the drag reverses, React updates the
    // underlying layout before we sample the still-visible starting point.
    const rects = new Map<HTMLElement, Box>()
    const effects = new Map<HTMLElement, Animation>()
    const timing = { id: 'split-preview', duration: 200, easing: 'ease-out' }
    function slide(node: HTMLElement, from: Box, to: Box) {
      rects.set(node, to)
      if (
        from.left === to.left &&
        from.top === to.top &&
        from.width === to.width &&
        from.height === to.height
      )
        return
      effects.set(node, node.animate([pixels(from), pixels(to)], timing))
    }
    frames.forEach((frame, i) => {
      if (frame) slide(frame, sources[i], destination(frame, width, height))
    })
    const starts = [...sources]
    if (insertion) {
      const before = sources[insertion.index - 1]
      const after = sources[insertion.index]
      // On a reversal, some of the previous opening may still be visible.
      // Use both live edges so the outline and dividers follow the pages.
      const start = before
        ? (vertical ? before.top + before.height : before.left + before.width) + paneGap
        : 0
      const end = after ? (vertical ? after.top : after.left) - paneGap : vertical ? height : width
      const step = (end - start + paneGap) / insertion.count
      const slots = area.querySelectorAll<HTMLElement>(':scope > .split-preview.insert')
      slots.forEach((slot, i) => {
        // Opposing edges preserve both 10 pt gutters, even before there
        // is room for the empty card. An empty gap gives a zero-width box.
        const position = start + i * step
        const rect = destination(slot, width, height)
        const edges = (p: number, span: number) =>
          vertical
            ? { top: p + 'px', bottom: height - p - span + 'px', height: 'auto' }
            : { left: p + 'px', right: width - p - span + 'px', width: 'auto' }
        starts.splice(
          insertion.index + i,
          0,
          vertical ? { ...rect, top: position } : { ...rect, left: position },
        )
        effects.set(
          slot,
          slot.animate(
            [
              edges(position, step - paneGap),
              vertical ? edges(rect.top, rect.height) : edges(rect.left, rect.width),
            ],
            timing,
          ),
        )
      })
    } else if (drop?.surface === 'pane' && drop.kind === 'replace') {
      const mark = area.querySelector<HTMLElement>(':scope > .split-preview.replace')
      if (mark && sources[drop.index]) slide(mark, sources[drop.index], destination(mark, width, height))
    }
    area.querySelectorAll<HTMLElement>(':scope > .split-divider').forEach((divider, i) => {
      const start = starts[i + 1]
      if (!start) return
      const end = destination(divider, vertical ? width : paneGap, vertical ? paneGap : height)
      slide(
        divider,
        vertical ? { ...end, top: start.top - paneGap } : { ...end, left: start.left - paneGap },
        end,
      )
    })

    function cancel() {
      if (last.current?.cancel !== cancel) return
      last.current = undefined
      for (const effect of effects.values()) effect.cancel()
      window.removeEventListener('resize', cancel)
      window.removeEventListener('pointerdown', cancel, true)
      motion.removeEventListener('change', cancel)
    }
    last.current = { key, tab: identity, rects, effects, cancel }
    window.addEventListener('resize', cancel)
    window.addEventListener('pointerdown', cancel, true)
    motion.addEventListener('change', cancel)
    if (!insertion)
      void Promise.allSettled([...effects.values()].map((effect) => effect.finished)).then(cancel)
  }, [surface, tab, insertion, drop, extent, enabled])
}
