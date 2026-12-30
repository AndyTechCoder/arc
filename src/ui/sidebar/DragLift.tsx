import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { Drag } from './drag'

type Size = { width: number; height: number }
function face({ width, height }: Size) {
  return { '--face-width': width + 'px', '--face-height': height + 'px' } as CSSProperties
}

// Keep each face at its natural text layout and scale the two images
// together. Only the size eases. The actual grab point tracks the mouse
// immediately, even when it reverses course halfway across the seam.
export function DragLift({
  drag,
  source,
  className,
  children,
  label,
}: {
  drag: Drag
  source: Size
  className: string
  children: ReactNode
  label: ReactNode
}) {
  const { x, y, dx, dy, splitCard: target } = drag
  const centered = drag.slot !== undefined && !drag.tileWidth
  const fx = centered ? 0.5 : dx / source.width
  const fy = centered ? 0.5 : dy / source.height
  const lift = useRef<HTMLDivElement>(null)
  const [last, remember] = useState<Size>()
  const [row, showRow] = useState(true)
  const card = target ?? last
  const over = !!target

  // Keep the outgoing face only until its opacity reaches zero. A
  // reversal must reuse the live faces. With Reduce Motion there is no
  // transition and neither the old favicon nor its observers should live on.
  if (target && (last?.width !== target.width || last.height !== target.height)) remember(target)
  if (!over && !row) showRow(true)
  useLayoutEffect(() => {
    const echo = lift.current!.querySelector('.drag-echo')
    if (!echo) return
    const fade = echo
      .getAnimations()
      .find((a) => a instanceof CSSTransition && a.transitionProperty === 'opacity')
    let active = true
    const finish = () => {
      if (!active) return
      if (over) showRow(false)
      else remember(undefined)
    }
    if (fade) void fade.finished.then(finish, finish)
    else finish()
    return () => {
      active = false
    }
  }, [over])
  return (
    <div
      ref={lift}
      aria-hidden
      className={'drag-lift' + (card ? ' morph' : '') + (target ? ' over-pane' : '')}
      style={
        {
          ...(target ?? source),
          left: x,
          top: y,
          transform: `translate(${-fx * 100}%,${-fy * 100}%)`,
          '--source-width': source.width + 'px',
          '--source-height': source.height + 'px',
        } as CSSProperties
      }
    >
      <div
        style={face(source)}
        className={'drag-image ' + (target ? 'drag-echo' : 'drag-preview') + className}
      >
        {row && children}
      </div>
      {card && (
        <div
          style={face(card)}
          className={'drag-image split ' + (target ? 'drag-preview' : 'drag-echo')}
        >
          {label}
        </div>
      )}
    </div>
  )
}
