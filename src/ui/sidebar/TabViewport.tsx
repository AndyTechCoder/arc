import { RowMotion } from './RowMotion'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import type { ID, Space } from '../../shared/types'
import { get, useUI } from '../store'

const animations = new WeakMap<HTMLElement, number>()
function cancel(view: HTMLElement) {
  const frame = animations.get(view)
  if (frame !== undefined) cancelAnimationFrame(frame)
  animations.delete(view)
}

// Rectangles include the arrival transform. Layout positions keep the
// target still during those first frames, even in a nested folder.
function frameOf(view: HTMLElement, row: HTMLElement) {
  let top = 0
  for (
    let node: HTMLElement | null = row;
    node && node !== view;
    node = node.offsetParent as HTMLElement | null
  ) {
    top += node.offsetTop
  }
  return { top, bottom: top + row.offsetHeight }
}

export function showSidebarRow(row: HTMLElement, instant = false) {
  const view = row.closest<HTMLElement>('.space-scroll')
  if (!view) return
  cancel(view)
  const { top, bottom } = frameOf(view, row)
  const start = view.scrollTop
  const end = Math.min(top, Math.max(start, bottom - view.clientHeight))
  if (Math.abs(start - end) < 0.5) return
  if (
    instant ||
    !get().data.settings.animations ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    view.scrollTop = end
    return
  }
  const begin = performance.now()
  const draw = (time: number) => {
    const fraction = Math.max(0, Math.min(1, (time - begin) / 220))
    view.scrollTop = end + (start - end) * (1 - fraction) ** 4
    if (fraction < 1) animations.set(view, requestAnimationFrame(draw))
    else animations.delete(view)
  }
  animations.set(view, requestAnimationFrame(draw))
}

type Props = {
  space: Space
  active?: ID
  adding: boolean
  positions: Map<ID, number>
  children: ReactNode
}

function byId(view: HTMLElement, id: ID) {
  return view.querySelector<HTMLElement>('[data-item="' + CSS.escape(id) + '"]')
}

export function TabViewport({ space, active, adding, positions, children }: Props) {
  const spaceId = space.id
  const motion = useUI((s) => s.data.settings.animations)
  const view = useRef<HTMLDivElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const [jump, setJump] = useState<'up' | 'down'>()
  const reveal = useUI((s) => s.sidebarReveal)
  const previous = useRef<{ spaceId?: ID; request?: typeof reveal }>({})
  const shown = useRef<HTMLElement | null>(null)
  const refresh = useRef<() => void>(() => {})

  useLayoutEffect(() => {
    const box = view.current!
    const content = stack.current!
    const side = box.parentElement!
    function measure() {
      const y = box.scrollTop
      const height = box.clientHeight
      const long = content.offsetHeight > height
      box.classList.toggle('overflowing', long)
      side.classList.toggle('above', y > 0.5)
      side.classList.toggle('below', content.offsetHeight > y + height + 0.5)
      const active = shown.current
      if (!active || !box.contains(active)) return setJump(undefined)
      const { top, bottom } = frameOf(box, active)
      setJump(bottom <= y ? 'up' : top >= y + height ? 'down' : undefined)
    }
    refresh.current = measure
    const interrupt = () => cancel(box)
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(content)
    box.addEventListener('scroll', measure)
    box.addEventListener('wheel', interrupt, { passive: true })
    box.addEventListener('pointerdown', interrupt)
    measure()
    return () => {
      cancel(box)
      observer.disconnect()
      box.removeEventListener('scroll', measure)
      box.removeEventListener('wheel', interrupt)
      box.removeEventListener('pointerdown', interrupt)
    }
  }, [])

  useLayoutEffect(() => {
    const box = view.current!
    const save = () => {
      positions.set(spaceId, box.scrollTop)
    }
    box.addEventListener('scroll', save)
    return () => box.removeEventListener('scroll', save)
  }, [spaceId, positions])

  useLayoutEffect(() => {
    const box = view.current!
    const switching = previous.current.spaceId !== spaceId
    const requested = reveal !== previous.current.request && reveal?.spaceId === spaceId
    previous.current = { spaceId, request: reveal }
    shown.current = active ? byId(box, active) : null
    if (switching) {
      cancel(box)
      box.classList.toggle('overflowing', stack.current!.offsetHeight > box.clientHeight)
      box.scrollTop = positions.get(spaceId) ?? 0
    }
    const target = requested
      ? byId(box, reveal.id)
      : adding
        ? box.querySelector<HTMLElement>('.new-tab')
        : shown.current
    if (target && (!switching || !positions.has(spaceId) || requested || adding))
      showSidebarRow(target, switching)
    refresh.current()
  }, [spaceId, active, adding, positions, reveal])

  // Pinning, dragging or moving a tab between folders can replace the
  // rendered row without changing the selection or the total list height.
  useLayoutEffect(() => {
    if (active && !shown.current?.isConnected) {
      const node = byId(view.current!, active)
      if (shown.current !== node) {
        shown.current = node
        refresh.current()
      }
    }
  })

  return (
    <div className="tab-viewport">
      <div className="space-scroll" ref={view}>
        <div className="tab-stack" ref={stack}>
          {children}
        </div>
      </div>
      <RowMotion space={space} stack={stack} motion={motion} />
      {jump && (
        <button
          type="button"
          aria-label="Scroll to Current Tab"
          className={'jump-to-tab ' + jump}
          onClick={() => {
            if (shown.current) showSidebarRow(shown.current)
          }}
        >
          {jump === 'up' ? (
            <ArrowUp size={15} strokeWidth={2.4} />
          ) : (
            <ArrowDown size={15} strokeWidth={2.4} />
          )}
        </button>
      )}
    </div>
  )
}
