import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { maximumFullList, sidebarIndex, sidebarPitch, sidebarSlice } from '../../shared/sidebarRows'
import { sidebarOrder } from '../../shared/sidebarOrder'
import type { ID, Space } from '../../shared/types'
import type { BrowserState } from '../store'

// Refresh once per eight rows, with enough extra rows for trackpad
// scrolling, the divider, New Tab, the search status and the bottom fade.
const chunk = 8
const margin = 20
function band(scroll: number, height: number) {
  const block = Math.floor(scroll / sidebarPitch / chunk) * chunk
  return {
    from: Math.max(0, block - margin),
    end: block + Math.ceil(height / sidebarPitch) + chunk + margin,
  }
}

export function useVisibleRows(
  s: BrowserState,
  space: Space,
  active: ID | undefined,
  collapsed: boolean,
  showPin: boolean,
  positions: Map<ID, number>,
) {
  const list = useRef<HTMLDivElement>(null)
  const { data, layout, editing, drag, sidebarRing, sidebarReveal } = s
  const { pinned, today } = space
  // A top-level selection does not reveal a child of a closed folder.
  // Collapsed pins can have a single row that follows the selection.
  const nested = active && !pinned.includes(active) && !today.includes(active) ? active : undefined
  const revealed = collapsed && showPin ? active : nested
  const order = sidebarOrder(data)
  const index = useMemo(
    () =>
      sidebarIndex(
        data,
        collapsed ? (showPin && revealed ? [revealed] : []) : pinned,
        today,
        layout,
        revealed,
      ),
    [
      order,
      pinned,
      today,
      layout.folders,
      layout.peeked,
      layout.foldedGroups,
      revealed,
      collapsed,
      showPin,
    ],
  )
  const large = index.lines.length > maximumFullList
  const [window, setWindow] = useState(() => band(positions.get(space.id) ?? 0, 800))
  const [focused, setFocused] = useState<string>()
  useLayoutEffect(() => {
    if (!large) return
    const box = list.current!.querySelector<HTMLElement>('.space-scroll')!
    let previous: ReturnType<typeof band> | undefined
    const sync = (immediate = false) => {
      const next = band(box.scrollTop, box.clientHeight)
      if (previous?.from === next.from && previous.end === next.end) return
      previous = next
      // Do not let a large scroll jump paint an empty frame, including
      // when the user interrupts the animated reveal of a distant item.
      if (immediate) flushSync(() => setWindow(next))
      else setWindow(next)
    }
    const resize = new ResizeObserver(() => sync())
    const scroll = () => sync(true)
    const focus = () =>
      setFocused(
        box.contains(document.activeElement)
          ? document.activeElement?.closest<HTMLElement>('[data-item]')?.dataset.item
          : undefined,
      )
    box.addEventListener('focusin', focus)
    box.addEventListener('focusout', focus)
    box.addEventListener('scroll', scroll, { passive: true })
    resize.observe(box)
    focus()
    sync()
    return () => {
      resize.disconnect()
      box.removeEventListener('focusin', focus)
      box.removeEventListener('focusout', focus)
      box.removeEventListener('scroll', scroll)
    }
  }, [large, space.id])
  const { from, end } = window
  const reveal = sidebarReveal?.spaceId === space.id ? sidebarReveal.id : undefined
  const ring = sidebarRing?.spaceId === space.id ? sidebarRing.id : undefined
  const source = drag?.ids[0]
  const rows = useMemo(
    () =>
      large
        ? sidebarSlice(index, from, end, [active, editing?.id, source, ring, reveal, focused])
        : sidebarSlice(index, 0, index.lines.length, []),
    [index, large, from, end, active, editing?.id, source, ring, reveal, focused],
  )
  return { list, rows }
}

// A gap has the IDs of its two reachable ends. Invisible group headings
// never take keyboard focus. Moving the ring mounts the target before the
// layout effect which moves it into view.
export function nextSidebarStop(root: Element, current: HTMLElement | null, down: boolean) {
  const stops = [
    ...root.querySelectorAll<HTMLElement>(
      ':is(.favorite,.side-row,[data-first-stop]):not(.incoming *,.instant-result)',
    ),
  ]
  if (!stops.length) return
  const index = current ? stops.indexOf(current) : -1
  const next = down ? index + 1 : index < 0 ? stops.length - 1 : index - 1
  const row = stops[(next + stops.length) % stops.length]
  const missing = down ? row.dataset.firstStop : row.dataset.lastStop
  return { row, id: missing ?? row.dataset.item ?? null, missing }
}
