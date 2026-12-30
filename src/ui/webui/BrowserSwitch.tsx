import { useRef, type ReactNode } from 'react'

type Press = { pointer: number; start: number; direction: number; target?: boolean }

// The label is clickable, but a drag starts only on the 26-point switch.
// Capturing that pointer keeps a reversal working outside the track.
export function BrowserSwitch({
  label,
  value,
  disabled,
  change,
  className,
  children,
}: {
  label: string
  value: boolean
  disabled?: boolean
  change: (checked: boolean) => void
  className: string
  children?: ReactNode
}) {
  const track = useRef<HTMLSpanElement>(null)
  const press = useRef<Press | null>(null)
  const dragged = useRef(false)
  return (
    <button
      type="button"
      className={className}
      role="switch"
      aria-label={label}
      aria-checked={value}
      disabled={disabled}
      onPointerDown={(e) => {
        if (disabled || !e.isPrimary || e.button !== 0) return
        dragged.current = false
        if (e.target !== track.current) return
        e.currentTarget.setPointerCapture(e.pointerId)
        press.current = {
          pointer: e.pointerId,
          start: e.clientX,
          direction: e.currentTarget.matches(':dir(rtl)') ? -1 : 1,
        }
      }}
      onPointerMove={(e) => {
        const active = press.current
        if (!active || active.pointer !== e.pointerId || disabled) return
        const dx = (e.clientX - active.start) * active.direction
        if (Math.abs(dx) < 5) return
        dragged.current = true
        const next = dx > 0
        if (active.target === next) return
        active.target = next
        if (next !== value) change(next)
      }}
      onLostPointerCapture={(e) => {
        if (press.current?.pointer === e.pointerId) press.current = null
      }}
      onKeyDown={(e) => {
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
      }}
      onClick={(e) => {
        // A click follows pointerup even when dragging in the direction
        // already selected. Keyboard and assistive activation have detail 0.
        if (e.detail && dragged.current) return
        change(!value)
      }}
    >
      {children}
      <span ref={track} aria-hidden="true" className="ws-switch" />
    </button>
  )
}
