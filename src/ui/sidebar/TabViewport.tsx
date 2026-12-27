import { RowMotion } from './RowMotion'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { SystemSymbol } from '../common/SystemSymbol'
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

export function showSidebarRow(row: HTMLElement, instant = false, duration = 220, settled?: () => void) {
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
  let previous = start
  const finish = () => {
    animations.delete(view)
    settled?.()
  }
  const draw = (time: number) => {
    // A native scrollbar, keyboard or accessibility action can move the
    // list between frames without sending a wheel or pointer event.
    if (view.scrollTop !== previous) return finish()
    const fraction = Math.max(0, Math.min(1, (time - begin) / duration))
    view.scrollTop = end + (start - end) * (1 - fraction) ** 4
    // Read back the offset Chromium actually committed at this scale.
    previous = view.scrollTop
    if (fraction < 1 && previous !== end) animations.set(view, requestAnimationFrame(draw))
    else finish()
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
  const legacy = useUI((s) => s.legacyScrollers)
  const view = useRef<HTMLDivElement>(null)
  const stack = useRef<HTMLDivElement>(null)
  const [jump, setJump] = useState<{ direction: 'up' | 'down'; title: string }>()
  const returning = useRef(false)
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
      if (returning.current && animations.has(box)) return
      returning.current = false
      if (!active || !box.contains(active)) return setJump(undefined)
      const { top, bottom } = frameOf(box, active)
      const direction = bottom <= y ? 'up' : top >= y + height ? 'down' : undefined
      if (!direction) return setJump(undefined)
      const title = active.getAttribute('aria-label') ?? ''
      setJump((previous) =>
        previous?.direction === direction && previous.title === title ? previous : { direction, title },
      )
    }
    refresh.current = measure
    const interrupt = () => {
      cancel(box)
      if (returning.current) measure()
    }
    // Page titles can finish loading while the row is outside the viewport.
    const labels = new MutationObserver((records) => {
      if (records.some((record) => record.target === shown.current)) measure()
    })
    labels.observe(content, { subtree: true, attributes: true, attributeFilter: ['aria-label'] })
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(content)
    let fade: number | undefined
    function scroll() {
      measure()
      if (side.hasAttribute('data-legacy-scrollers')) return
      box.classList.add('show-scroller')
      clearTimeout(fade)
      fade = window.setTimeout(() => box.classList.remove('show-scroller'), 650)
    }
    box.addEventListener('scroll', scroll)
    box.addEventListener('wheel', interrupt, { passive: true })
    box.addEventListener('pointerdown', interrupt)
    measure()
    return () => {
      cancel(box)
      observer.disconnect()
      labels.disconnect()
      clearTimeout(fade)
      box.removeEventListener('scroll', scroll)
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
    <div className="tab-viewport" data-legacy-scrollers={legacy || undefined}>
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
          className={'jump-to-tab ' + jump.direction}
          data-tip={jump.title}
          data-tip-cursor
          onPointerDown={(event) => {
            if (event.isPrimary && event.button === 0)
              event.currentTarget.setPointerCapture(event.pointerId)
          }}
          onClick={() => {
            returning.current = true
            setJump(undefined)
            if (shown.current) showSidebarRow(shown.current, false, 200, refresh.current)
          }}
        >
          <SystemSymbol name={jump.direction === 'up' ? 'jumpUp' : 'jumpDown'}>
            <svg aria-hidden width="10" height="12" viewBox="0 0 10 12">
              <path
                transform={jump.direction === 'up' ? 'rotate(180 5 6)' : undefined}
                d="M5 1v10m-4-4 4 4 4-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.95"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </SystemSymbol>
        </button>
      )}
    </div>
  )
}
